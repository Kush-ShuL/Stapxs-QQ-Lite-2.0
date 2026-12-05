export type QuoteFailure = 'unavailable' | 'timeout'

export type QuotedMessage = {
    message_id: string | number
    message: any[]
    [key: string]: any
}

type QuoteSession = { id: string | number; type: string; selfId?: string | number }

export function replyTargetId(segment: Record<string, unknown>): string {
    for (const value of [segment.id, segment.message_id, segment.message_seq, segment.seq]) {
        if (value != null && String(value).trim() && String(value) !== '0') return String(value)
    }
    return ''
}

// Some adapters send the conversation sequence as reply.id until they know the OneBot ID.
export function findQuotedMessage(messages: readonly any[], id: string | number | undefined) {
    const key = String(id ?? '').trim()
    if (!key || key === '0') return undefined
    const exact = messages.find(msg => String(msg.message_id) === key || msg.fake_message_id === key)
    if (exact) return exact
    const matches = messages.filter(msg => [msg.message_seq, msg.seq_id, msg.real_seq, msg.seq]
        .some(seq => seq != null && String(seq) === key))
    return matches.length === 1 ? matches[0] : undefined
}

export type QuoteEntry = {
    status: 'loading' | 'ready' | 'error'
    message?: QuotedMessage
    failure?: QuoteFailure
}

export class QuoteRequestError extends Error {
    failure: QuoteFailure

    constructor(failure: QuoteFailure) {
        super(failure)
        this.failure = failure
    }
}

export function belongsToSession(raw: any, session: QuoteSession): boolean {
    if (raw.message_type != null && raw.message_type !== (session.type === 'group' ? 'group' : 'private')) return false
    if (session.type === 'group') {
        // OneBot 11 get_msg does not require group_id; validate it when an adapter supplies it.
        return raw.group_id == null || String(raw.group_id) === String(session.id)
    }
    if (raw.group_id != null && raw.message_type !== 'private') return false
    if (session.selfId == null) return true
    const peers = [raw.user_id, raw.target_id, raw.sender?.user_id]
        .filter(value => value != null && String(value) !== String(session.selfId))
    return peers.every(value => String(value) === String(session.id))
}

function validateResponse(response: any, id: string, session: QuoteSession) {
    const raw = response?.data
    if (response?.status !== 'ok' || Number(response.retcode ?? 0) !== 0 ||
        !raw || !findQuotedMessage([raw], id) || !raw.sender || raw.time == null ||
        !Number.isFinite(Number(raw.time)) || !belongsToSession(raw, session)) {
        throw new QuoteRequestError('unavailable')
    }
    return raw
}

export async function requestQuotedMessage(options: {
    id: string
    session: QuoteSession
    action: string
    call: (action: string, params: Record<string, unknown>, timeout: number) => Promise<any>
    normalize: (message: any) => Promise<any[]>
    history?: (messageId: string | number) => Promise<QuotedMessage[]>
    isActive: () => boolean
}): Promise<QuotedMessage | null> {
    if (!options.isActive()) return null
    const numericId = Number(options.id)
    const messageId = /^-?\d+$/.test(options.id) && Number.isSafeInteger(numericId) ? numericId : options.id
    try {
        const response = await options.call(options.action, { message_id: messageId }, 10000)
        if (!options.isActive()) return null
        const raw = validateResponse(response, options.id, options.session)
        const [message] = await options.normalize(raw)
        if (!options.isActive()) return null
        if (message) return message
        throw new QuoteRequestError('unavailable')
    } catch (error) {
        if (!options.isActive()) return null
        if (options.history) {
            const page = await options.history(messageId)
            if (!options.isActive()) return null
            const original = findQuotedMessage(page.filter(msg => msg.sender && belongsToSession(msg, options.session)), options.id)
            if (original) return original
        }
        throw new QuoteRequestError(error instanceof Error && 'echo' in error ? 'timeout' : 'unavailable')
    }
}

type QuoteJob = {
    id: string
    generation: number
    resolve: (message: QuotedMessage | null) => void
    promise: Promise<QuotedMessage | null>
}

/** A bounded, session-scoped cache. It never inserts results into chat history. */
export class QuotedMessageLoader {
    readonly entries = new Map<string, QuoteEntry>()
    generation = 0
    private running = 0
    private readonly queue: QuoteJob[] = []
    private readonly pending = new Map<string, Promise<QuotedMessage | null>>()
    private readonly recalledInFlight = new Set<string>()
    private readonly request: (id: string, isActive: () => boolean) => Promise<QuotedMessage | null>
    private readonly changed: () => void
    private readonly limit: number

    constructor(
        request: (id: string, isActive: () => boolean) => Promise<QuotedMessage | null>,
        changed: () => void = () => {},
        limit = 128,
    ) {
        this.request = request
        this.changed = changed
        this.limit = limit
    }

    reset() {
        this.generation++
        this.entries.clear()
        this.pending.clear()
        this.recalledInFlight.clear()
        for (const job of this.queue.splice(0)) job.resolve(null)
        this.changed()
    }

    load(messageId: string | number, retry = false): Promise<QuotedMessage | null> {
        const id = String(messageId)
        if (!id || id === 'undefined' || id === 'null') return Promise.resolve(null)
        const pending = this.pending.get(id)
        if (pending !== undefined) return pending
        const cached = this.entries.get(id)
        if (cached && (cached.status === 'ready' || !retry)) {
            // Refresh insertion order for LRU eviction.
            this.entries.delete(id)
            this.entries.set(id, cached)
            return Promise.resolve(cached.message ?? null)
        }
        let resolve!: QuoteJob['resolve']
        const promise = new Promise<QuotedMessage | null>(done => { resolve = done })
        this.pending.set(id, promise)
        this.entries.set(id, { status: 'loading' })
        this.queue.push({ id, generation: this.generation, resolve, promise })
        this.changed()
        this.drain()
        return promise
    }

    revoke(messageId: string | number) {
        const id = String(messageId)
        if (this.pending.has(id)) this.recalledInFlight.add(id)
        // Also remember recalls that arrive while the original request is in flight.
        const marker: QuoteEntry = {
            status: 'ready',
            message: { message_id: id, revoke: true, message: [] },
        }
        this.entries.set(id, marker)
        for (const [alias, entry] of this.entries) {
            if (String(entry.message?.message_id) === id) this.entries.set(alias, marker)
        }
        this.trim()
        this.changed()
    }

    private trim() {
        for (const [id, entry] of this.entries) {
            if (this.entries.size <= this.limit) break
            if (entry.status !== 'loading') this.entries.delete(id)
        }
    }

    private drain() {
        while (this.running < 2 && this.queue.length > 0) {
            const job = this.queue.shift()!
            this.running++
            void this.run(job)
        }
    }

    private async run(job: QuoteJob) {
        const isActive = () => job.generation === this.generation
        let result: QuotedMessage | null = null
        try {
            // A queued request may have been recalled before it starts.
            if (this.recalledInFlight.has(job.id) || this.entries.get(job.id)?.message?.revoke) return
            const message = await this.request(job.id, isActive)
            if (!isActive()) return
            if (!message || !Array.isArray(message.message)) {
                throw new QuoteRequestError('unavailable')
            }
            if (this.recalledInFlight.has(job.id) || this.entries.get(job.id)?.message?.revoke) return
            const cached = this.entries.get(String(message.message_id))?.message
            result = cached?.revoke ? cached : message
            this.entries.set(job.id, { status: 'ready', message: result })
        } catch (error) {
            if (isActive() && !this.recalledInFlight.has(job.id) && !this.entries.get(job.id)?.message?.revoke) {
                this.entries.set(job.id, {
                    status: 'error',
                    failure: error instanceof QuoteRequestError ? error.failure : 'unavailable',
                })
            }
        } finally {
            if (isActive()) {
                if (this.pending.get(job.id) === job.promise) this.pending.delete(job.id)
                this.recalledInFlight.delete(job.id)
                this.trim()
                this.changed()
            }
            job.resolve(result)
            this.running--
            this.drain()
        }
    }
}

/** Retain the existing compact media preview without rendering heavy attachments. */
export function quotePreviewMessage(message: QuotedMessage | undefined): QuotedMessage | null {
    if (!message || message.revoke) return null
    const fallbackTypes = new Set(['video', 'record', 'file', 'json', 'xml', 'forward'])
    if (message.message.some((segment: any) => fallbackTypes.has(segment.type))) return null
    let hasImage = false
    return {
        ...message,
        message: message.message.filter((segment: any) => {
            if (segment.type === 'reply') return false
            if (segment.type !== 'image' && segment.type !== 'mface') return true
            if (hasImage) return false
            hasImage = true
            return true
        }),
    }
}
