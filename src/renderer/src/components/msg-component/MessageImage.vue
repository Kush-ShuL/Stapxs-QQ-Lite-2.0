<template>
    <img v-if="src" :key="src" :src="src" :alt="item.summary || $t('图片')" :title="item.summary || $t('预览图片')"
        data-type="image" @load="$emit('loaded', $event)" @click="$emit('preview', $event)" @error="recover">
    <button v-else type="button" class="msg-img-placeholder" :disabled="loading" @click.stop="retry">
        <font-awesome-icon :icon="['fas', 'image']" />
        <span>{{ loading ? $t('加载中') : failed ? $t('加载图片失败') + '，' + $t('点击重试') : $t('点击加载图片') }}</span>
    </button>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Connector, login } from '@renderer/function/connect'
import type { MsgItemElem } from '@renderer/function/elements/information'
import { dbGetImage, hashUrl } from '@renderer/function/utils/localHistoryUtil'
import { getSentPreviews, imageSource, isImageSegment, sentImageKey, sentPreviewKey } from '@renderer/function/utils/messageImage'
import { decodeCQ } from '@renderer/function/utils/cqCode'
import { backend } from '@renderer/runtime/backend'
import { useAuthStore } from '@renderer/state/auth'
import { useSettingsStore } from '@renderer/state/settings'

const props = defineProps<{ item: MsgItemElem, messageId: string | number, imageIndex: number, own: boolean, cached: boolean }>()
defineEmits<{ loaded: [event: Event], preview: [event: MouseEvent] }>()
const settings = useSettingsStore()
const auth = useAuthStore()
const source = computed(() => imageSource(props.item))
const preview = computed(() => props.own
    ? getSentPreviews(sentPreviewKey(login.address, auth.loginInfo.uin, props.messageId))?.[props.imageIndex]
    : undefined)
const src = ref('')
const loading = ref(false)
const failed = ref(false)
let generation = 0
let candidates: AsyncGenerator<string | undefined> | undefined

async function fromCache() {
    if (settings.sysConfig.disable_local_history_image_cache || !settings.sysConfig.enable_local_history || backend.type !== 'tauri') return
    const account = auth.loginInfo.uin
    let hit = props.own ? await dbGetImage(account, sentImageKey(props.messageId, props.imageIndex)) : null
    const url = source.value
    if (!hit && url?.startsWith('http')) hit = await dbGetImage(account, await hashUrl(url))
    if (hit) return 'data:' + hit.mimeType + ';base64,' + hit.data
    return undefined
}

async function* imageCandidates(token: number): AsyncGenerator<string | undefined> {
    yield preview.value
    if (props.cached || props.own) yield await fromCache()
    yield source.value
    yield imageSource({ type: 'image', file: props.item.file })
    if (!props.cached && !props.own) yield await fromCache()
    const file = props.item.file_id || props.item.file
    if (token !== generation) return
    if (file && !/^(base64:|data:|blob:)/i.test(file)) {
        const response = await Connector.callRawApi('get_image', { file }, 10000).catch(() => null)
        const image = response?.data
        if (image?.base64) yield /^(base64:|data:)/i.test(image.base64)
            ? imageSource({ type: 'image', file: image.base64 }) : 'data:image/png;base64,' + image.base64
        if (image) yield imageSource(image)
    }
    if (!props.own || !props.messageId || token !== generation) return
    const reply = await Connector.callRawApi('get_msg', { message_id: props.messageId }, 10000).catch(() => null)
    const raw = reply?.data
    if (!raw || String(raw.message_id) !== String(props.messageId) || String(raw.sender?.user_id) !== String(auth.loginInfo.uin)) return
    const segments = typeof raw.message === 'string' ? decodeCQ(raw.message) : raw.message
    const item = Array.isArray(segments) && segments.filter(isImageSegment)[props.imageIndex]
    if (item) yield imageSource(item.data ?? item)
}

let attempted = new Set<string>()
async function showNext() {
    const token = generation
    const iterator = candidates
    if (!iterator) return
    loading.value = true
    src.value = ''
    try {
        while (token === generation) {
            const { value, done } = await iterator.next()
            if (token !== generation) return
            if (done) break
            if (!value || attempted.has(value)) continue
            attempted.add(value)
            src.value = backend.proxyUrl(value, true)
            return
        }
    } finally {
        if (token === generation) {
            loading.value = false
            failed.value = !src.value
        }
    }
}
function retry() {
    attempted = new Set()
    candidates = imageCandidates(++generation)
    failed.value = false
    void showNext()
}
function recover(event: Event) {
    if ((event.target as HTMLImageElement).getAttribute('src') === src.value) void showNext()
}
watch(() => [preview.value, source.value, props.item.file, props.item.file_id, props.cached, props.messageId,
    props.imageIndex, settings.sysConfig.opt_no_auto_load_image], (_, __, cleanup) => {
    cleanup(() => { generation++ })
    src.value = ''
    failed.value = false
    loading.value = false
    if (!settings.sysConfig.opt_no_auto_load_image || (props.own && (preview.value ?? source.value)?.startsWith('data:image/'))) retry()
}, { immediate: true })
</script>
