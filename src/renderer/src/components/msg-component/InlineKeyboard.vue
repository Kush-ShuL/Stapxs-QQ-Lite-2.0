<template>
    <div v-if="rows.length" class="bot-keyboard">
        <div v-for="(row, r) in rows" :key="r" class="bot-button-row">
            <button v-for="(button, c) in row" :key="c" type="button"
                :class="{ primary: button.style === 1 }" :disabled="!enabled(button) || pending.has(button)"
                @click.stop="activate(button)">
                {{ visited.has(button) && button.visitedLabel ? button.visitedLabel : button.label }}
            </button>
        </div>
    </div>
    <span v-else class="msg-unknown">{{ $t('按钮暂不可用') }}</span>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import { openLink } from '@renderer/function/utils/appUtil'
import { getOneBotResponseError } from '@renderer/function/utils/fileTransferUtil'
import { Connector } from '@renderer/function/connect'
import { PopInfo, PopType } from '@renderer/function/base'
import { i18n } from '@renderer/main'

const props = defineProps<{ segment: any, message: any, interactive: boolean }>()
const emit = defineEmits<{ command: [text: string, enter: boolean, reply: boolean] }>()
const keyboard = computed(() => {
    let content = props.segment.content ?? props.segment.data ?? props.segment
    if (typeof content === 'string') {
        try { content = JSON.parse(content) } catch { return {} }
    }
    return content?.keyboard?.content ?? content?.content ?? content ?? {}
})

function readButton(raw: any) {
    const render = raw.render_data ?? raw.renderData ?? raw
    const action = raw.action ?? raw
    return {
        id: raw.id, label: render.label, visitedLabel: render.visited_label ?? render.visitedLabel,
        style: Number(render.style), type: Number(action.type), data: String(action.data ?? ''),
        enter: Boolean(action.enter), reply: Boolean(action.is_reply ?? action.isReply ?? action.reply),
    }
}
type Button = ReturnType<typeof readButton>
const rows = computed<Button[][]>(() => (Array.isArray(keyboard.value.rows) ? keyboard.value.rows : [])
    .map((row: any) => (Array.isArray(row?.buttons) ? row.buttons : [])
        .filter(Boolean).map(readButton).filter((button: Button) => button.label))
    .filter((row: Button[]) => row.length))
const appId = computed(() => keyboard.value.bot_appid ?? keyboard.value.botAppid ?? props.segment.bot_appid ?? props.segment.botAppid)
const pending = reactive(new Set<Button>())
const visited = reactive(new Set<Button>())
function enabled(button: Button) {
    if (button.type === 0) return /^https?:\/\//i.test(button.data)
    if (!props.interactive) return false
    if (button.type === 1) return !!(props.message.group_id && appId.value && button.id)
    return button.type === 2 && !!button.data.trim()
}
async function activate(button: Button) {
    if (!enabled(button) || pending.has(button)) return
    if (button.type === 0) openLink(button.data)
    else if (button.type === 2) emit('command', button.data, button.enter, button.reply)
    else {
        pending.add(button)
        try {
            const seq = props.message.seq_id ?? props.message.message_seq ?? props.message.real_seq ?? props.message.seq
            const result = await Connector.callRawApi('click_inline_keyboard_button', {
                group_id: String(props.message.group_id), bot_appid: String(appId.value), button_id: String(button.id),
                callback_data: button.data, ...(seq != null && { msg_seq: String(seq) }),
            })
            const error = getOneBotResponseError(result) || (result.data?.result ? result.data.errMsg || i18n.global.t('操作失败') : undefined)
            if (error) throw new Error(error)
            if (result.data?.promptText) new PopInfo().add(PopType.INFO, result.data.promptText)
        } catch (error) {
            new PopInfo().add(PopType.ERR, (error as Error).message)
            return
        } finally { pending.delete(button) }
    }
    visited.add(button)
}
</script>

<style scoped>
.bot-keyboard { display: grid; gap: 5px; margin-block: 4px; }
.bot-button-row { display: flex; flex-wrap: wrap; gap: 5px; }
.bot-button-row button {
    flex: 1 1 auto;
    min-width: 0;
    padding: 6px 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 14px;
    overflow-wrap: anywhere;
    color: inherit;
    background: color-mix(in srgb, currentColor 9%, transparent);
    cursor: pointer;
}
.bot-button-row button.primary { color: var(--color-main); }
.bot-button-row button:hover:enabled { background: color-mix(in srgb, currentColor 16%, transparent); }
.bot-button-row button:disabled { opacity: .6; cursor: default; }
</style>
