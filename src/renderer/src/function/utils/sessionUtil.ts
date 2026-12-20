import type { Session } from '../elements/information'

// Store only the fields needed to paint the recent conversation list before contacts arrive.
export function saveRecentSessions(account: string | number, sessions: ReadonlyMap<number, Session>, includePreview: boolean) {
    if (!account) return
    const rows = [...sessions.values()].sort((a, b) => (b.time ?? 0) - (a.time ?? 0)).slice(0, 100)
        .map(({ user_id, group_id, nickname, remark, group_name, time, message_id, raw_msg, raw_msg_base }) => ({
            user_id, group_id, nickname, remark, group_name, time, message_id,
            ...(includePreview ? { raw_msg: raw_msg?.slice(0, 240), raw_msg_base: raw_msg_base?.slice(0, 240) } : {}),
        }))
    try { localStorage.setItem('recent-sessions:' + account, JSON.stringify(rows)) } catch { /* Storage can be unavailable. */ }
}

export function restoreRecentSessions(account: string | number, sessions: Map<number, Session>) {
    try {
        const rows = JSON.parse(localStorage.getItem('recent-sessions:' + account) ?? '[]') as Session[]
        for (const row of rows) {
            const id = getSessionId(row)
            if (id > 0 && !sessions.has(id)) sessions.set(id, row)
        }
    } catch { /* Continue with the network list. */ }
}

export function getSessionId(item: Session) {
    return Number(item.user_id ?? item.group_id)
}

export function pinnedSessionIds(topInfo: Record<string, (number | string)[]> | null, account: string | number) {
    const ids = topInfo?.[account]
    return new Set(Array.isArray(ids) ? ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0) : [])
}

export function findSessionContact(
    contacts: Session[],
    sessionId: number,
) {
    return contacts.find((item) => {
        return getSessionId(item) === sessionId
    })
}

export function getMissingGroupPreviewSessions(
    contacts: Session[],
    knownSessions: ReadonlyMap<number, Session>,
) {
    return contacts.filter((item) => {
        const sessionId = getSessionId(item)
        return Boolean(item.group_id) &&
            Number.isFinite(sessionId) &&
            sessionId > 0 &&
            !item.time &&
            !item.raw_msg &&
            !knownSessions.has(sessionId)
    })
}

export function resolveIncomingSession(
    contacts: Session[],
    sessionId: number,
    isGroup: boolean,
    senderName?: string,
) {
    const contact = findSessionContact(contacts, sessionId)
    if (contact) return contact

    // 消息事件可能早于好友/群列表返回。先保留会话动态状态，列表加载后再合并真实资料。
    if (isGroup) {
        return {
            group_id: sessionId,
            group_name: String(sessionId),
        } as Session
    }
    return {
        user_id: sessionId,
        nickname: senderName || String(sessionId),
        remark: '',
    } as Session
}

const SESSION_STATE_KEYS = [
    'new_msg',
    'raw_msg',
    'raw_msg_base',
    'time',
    'always_top',
    'message_id',
    'highlight',
] as const

type SessionStateKey = (typeof SESSION_STATE_KEYS)[number]

function copyDefinedSessionState<K extends SessionStateKey>(
    contact: Session,
    currentSession: Session,
    key: K,
) {
    const value = currentSession[key]
    if (value !== undefined) {
        contact[key] = value
    }
}

export function mergeSessionState(
    contact: Session,
    currentSession: Session,
) {
    SESSION_STATE_KEYS.forEach((key) =>
        copyDefinedSessionState(contact, currentSession, key),
    )
    return contact
}

/**
 * 让真实联系人接管消息早到时创建的占位会话。
 * 返回 true 表示 Map 中的对象引用已替换，调用方需要重建派生会话列表。
 */
export function mergeEarlySessionContacts(
    contacts: Session[],
    sessions: Map<number, Session>,
) {
    let didMerge = false
    contacts.forEach((contact) => {
        const sessionId = getSessionId(contact)
        const currentSession = sessions.get(sessionId)
        if (currentSession && currentSession !== contact) {
            sessions.set(
                sessionId,
                mergeSessionState(contact, currentSession),
            )
            didMerge = true
        }
    })
    return didMerge
}
