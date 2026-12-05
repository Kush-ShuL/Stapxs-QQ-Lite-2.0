import type { MsgItemElem } from '../elements/information'
import { shallowReactive } from 'vue'

const sentPreview = Symbol('sent image preview')
type ImageSegment = MsgItemElem & { [sentPreview]?: string }

export function isImageSegment(segment: MsgItemElem) {
    return segment.type === 'image' || segment.type === 'mface'
}

export function imageSource(image: ImageSegment): string | undefined {
    for (const value of [image[sentPreview], image.url, image.file]) {
        if (typeof value !== 'string') continue
        if (/^(https?:\/\/|data:image\/|blob:)/i.test(value)) return value
        if (value.startsWith('base64://')) return 'data:image/png;base64,' + value.slice(9)
    }
    return undefined
}

export function mergeSentMessage(pending: any, confirmed: any) {
    const originals = pending.message.filter(isImageSegment)
    let index = 0
    for (const item of confirmed.message ?? []) {
        if (!isImageSegment(item)) continue
        const original = originals[index++]
        const preview = original && imageSource(original)
        if (preview?.startsWith('data:image/')) item[sentPreview] = preview
    }
    Object.assign(pending, confirmed)
    delete pending.fake_msg
}

export function sentImageKey(messageId: string | number, imageIndex: number) {
    return JSON.stringify(['sent-image', String(messageId), imageIndex])
}

// Keep recent uploads available when a history refresh replaces the rendered message.
const previews = shallowReactive(new Map<string, (string | undefined)[]>())
const memoryLimit = 48 * 1024 * 1024
let storedLength = 0

export function sentPreviewKey(server: string, account: string | number, id: string | number) {
    return JSON.stringify([server, String(account), String(id)])
}

export function getSentPreviews(key: string) {
    return previews.get(key)
}

export function forgetSentPreviews(key: string) {
    const sources = previews.get(key)
    if (!sources) return
    for (const source of sources) storedLength -= source?.length ?? 0
    previews.delete(key)
}

export function rememberSentPreviews(key: string, sources: (string | undefined)[]) {
    forgetSentPreviews(key)
    if (!sources.some(Boolean)) return
    previews.set(key, sources)
    for (const source of sources) storedLength += source?.length ?? 0
    for (const oldest of previews.keys()) {
        if (previews.size <= 1 || (previews.size <= 100 && storedLength <= memoryLimit)) break
        forgetSentPreviews(oldest)
    }
}
