import type { MsgItemElem } from '../elements/information'

const sentPreview = Symbol('sent image preview')
type ImageSegment = MsgItemElem & { [sentPreview]?: string }

export function imageSource(image: ImageSegment): string | undefined {
    for (const value of [image[sentPreview], image.url, image.file]) {
        if (typeof value !== 'string') continue
        if (/^(https?:\/\/|data:image\/|blob:)/i.test(value)) return value
        if (value.startsWith('base64://')) return 'data:image/png;base64,' + value.slice(9)
    }
    return undefined
}

export function mergeSentMessage(pending: any, confirmed: any) {
    const originals = pending.message.filter((item: MsgItemElem) => item.type === 'image')
    let index = 0
    for (const item of confirmed.message ?? []) {
        if (item.type !== 'image') continue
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
