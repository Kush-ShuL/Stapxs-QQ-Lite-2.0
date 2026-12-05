import type { MsgItemElem } from '../elements/information'

function unescapeCQ(value: string, parameter = false): string {
    if (parameter) value = value.replaceAll('&#44;', ',')
    return value.replaceAll('&#91;', '[').replaceAll('&#93;', ']').replaceAll('&amp;', '&')
}

function escapeCQ(value: string, parameter = false): string {
    const escaped = value.replaceAll('&', '&amp;').replaceAll('[', '&#91;').replaceAll(']', '&#93;')
    return parameter ? escaped.replaceAll(',', '&#44;') : escaped
}

export function decodeCQ(text: string): MsgItemElem[] {
    const segments: MsgItemElem[] = []
    let offset = 0
    for (const match of text.matchAll(/\[CQ:(\w+)((?:,[\w.-]+=[^,\]]*)*)\]/g)) {
        if (match.index > offset) segments.push({ type: 'text', text: unescapeCQ(text.slice(offset, match.index)) })
        const segment: MsgItemElem = { type: match[1] }
        for (const field of match[2].split(',').slice(1)) {
            const split = field.indexOf('=')
            const key = field.slice(0, split)
            if (key !== '__proto__') segment[key === 'type' ? '_type' : key] = unescapeCQ(field.slice(split + 1), true)
        }
        segments.push(segment)
        offset = match.index + match[0].length
    }
    if (offset < text.length) segments.push({ type: 'text', text: unescapeCQ(text.slice(offset)) })
    return segments
}

export function encodeCQ(segments: MsgItemElem[]): string {
    return segments.map(segment => {
        if (segment.type === 'text') return escapeCQ(segment.text)
        const fields = Object.entries(segment)
            .filter(([key, value]) => key !== 'type' && key !== 'data' && value != null && typeof value !== 'object')
            .map(([key, value]) => ',' + (key === '_type' ? 'type' : key) + '=' + escapeCQ(String(value), true))
        if (typeof segment.data === 'string') fields.push(',data=' + escapeCQ(segment.data, true))
        return '[CQ:' + segment.type + fields.join('') + ']'
    }).join('')
}
