<template>
    <div id="main-input" ref="editor" class="message-editor" role="textbox"
        :contenteditable="!disabled" :aria-disabled="disabled" :aria-multiline="multiline"
        :aria-label="$t('消息输入框')" :data-placeholder="placeholder"
        @input="syncInput" @blur="rememberSelection" @paste="paste"
        @dragover.prevent @drop.prevent="drop" @beforeinput="beforeInput" @dblclick="editImage" />
</template>

<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'
import type { MsgItemElem } from '@renderer/function/elements/information'
import { getMsgRawTxt } from '@renderer/function/utils/msgUtil'
import Emoji from '@renderer/function/model/emoji'

const props = defineProps<{
    modelValue: string
    segments: MsgItemElem[]
    images: Map<number, string>
    chatId: number
    multiline: boolean
    disabled: boolean
    placeholder?: string
}>()
const emit = defineEmits<{
    'update:modelValue': [value: string]
    files: [files: File[]]
    editImage: [index: number]
}>()
const editor = useTemplateRef<HTMLDivElement>('editor')
let savedSelection = { start: 0, end: 0 }

function serialize(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (node instanceof HTMLElement) {
        if (node.dataset.token) return node.dataset.token
        if (node.tagName === 'BR') return node.nextSibling ? '\n' : ''
    }
    return Array.from(node.childNodes, (child, index) => {
        const block = child instanceof HTMLElement && (child.tagName === 'DIV' || child.tagName === 'P')
        return (block && index > 0 ? '\n' : '') + serialize(child)
    }).join('')
}

function rememberSelection() {
    const root = editor.value
    const sel = window.getSelection()
    if (root && sel?.rangeCount) {
        const range = sel.getRangeAt(0)
        if (root.contains(range.commonAncestorContainer)) {
            const prefix = range.cloneRange()
            prefix.selectNodeContents(root)
            prefix.setEnd(range.startContainer, range.startOffset)
            const start = serialize(prefix.cloneContents()).length
            savedSelection = { start, end: start + serialize(range.cloneContents()).length }
        }
    }
    return savedSelection
}

function placeCaret(offset: number) {
    const root = editor.value
    if (!root) return
    const range = document.createRange()
    range.selectNodeContents(root)
    range.collapse(false)
    let remaining = offset
    for (const node of root.childNodes) {
        const length = serialize(node).length
        if (remaining <= length) {
            if (node.nodeType === Node.TEXT_NODE) range.setStart(node, remaining)
            else if (remaining === 0) range.setStartBefore(node)
            else range.setStartAfter(node)
            range.collapse(true)
            break
        }
        remaining -= length
    }
    root.focus()
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    savedSelection = { start: offset, end: offset }
}

function render() {
    const root = editor.value
    if (!root) return
    const fragment = document.createDocumentFragment()
    let offset = 0
    for (const match of props.modelValue.matchAll(/\[SQ:(\d+)\]/g)) {
        const index = Number(match[1])
        const seg = props.segments[index]
        if (!seg) continue
        fragment.append(props.modelValue.slice(offset, match.index))
        const token = document.createElement('span')
        token.dataset.token = match[0]
        token.contentEditable = 'false'
        const face = seg.type === 'face' ? Emoji.get(Number(seg.id)) : undefined
        const label = face?.description || getMsgRawTxt({ group_id: props.chatId, message: [seg] }) ||
            (seg.type === 'at' ? '@' + seg.qq : '[' + seg.type + ']')
        const src = props.images.get(index) || (seg.type === 'image' && (seg.url || seg.file)) ||
            (face?.type === 'apng' && face.value)
        if (src && /^(https?:|data:image\/|blob:|\/|\.\/)/i.test(src)) {
            const img = document.createElement('img')
            img.src = src
            img.alt = label
            img.draggable = false
            token.append(img)
        } else token.textContent = face?.type === 'emoji' ? face.value : label
        fragment.append(token)
        offset = match.index + match[0].length
    }
    if (offset < props.modelValue.length) fragment.append(props.modelValue.slice(offset))
    root.replaceChildren(fragment)
    savedSelection = { start: props.modelValue.length, end: props.modelValue.length }
}

function syncInput() {
    if (!editor.value) return
    emit('update:modelValue', serialize(editor.value))
    rememberSelection()
}

function beforeInput(event: InputEvent) {
    if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
        event.preventDefault()
        if (props.multiline) document.execCommand('insertText', false, '\n')
    }
}

function drop(event: DragEvent) {
    if (!props.disabled && event.dataTransfer?.files.length) emit('files', Array.from(event.dataTransfer.files))
}

function paste(event: ClipboardEvent) {
    event.preventDefault()
    if (props.disabled) return
    const clipboard = event.clipboardData
    if (!clipboard) return
    const files = Array.from(clipboard.files)
    if (files.length) emit('files', files)
    else {
        const text = clipboard.getData('text/plain')
        document.execCommand('insertText', false, props.multiline ? text : text.replace(/[\r\n]+/g, ' '))
    }
}

function editImage(event: MouseEvent) {
    const token = (event.target as HTMLElement).closest<HTMLElement>('[data-token]')?.dataset.token
    if (token) emit('editImage', Number(token.slice(4, -1)))
}

watch(() => props.modelValue, value => {
    if (editor.value && serialize(editor.value) !== value) render()
}, { flush: 'post' })
watch(() => props.images, render, { deep: true, flush: 'post' })
onMounted(render)
defineExpose({ rememberSelection, placeCaret, focus: () => editor.value?.focus() })
</script>

<style scoped>
.message-editor {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    min-height: 32px;
    padding: 5px 2px;
    font-family: "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif;
    font-size: 15px;
    font-weight: 400;
    line-height: 22px;
    max-height: 40vh;
    overflow-y: auto;
    color: var(--color-font);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    outline: none;
}
.message-editor:empty::before { content: attr(data-placeholder); color: var(--color-font-2); }
.message-editor :deep([data-token]) { color: var(--color-main); }
.message-editor :deep(img) { max-width: 100px; max-height: 56px; vertical-align: middle; border-radius: 4px; }
</style>
