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
import { Connector } from '@renderer/function/connect'
import type { MsgItemElem } from '@renderer/function/elements/information'
import { dbGetImage, hashUrl } from '@renderer/function/utils/localHistoryUtil'
import { imageSource, sentImageKey } from '@renderer/function/utils/messageImage'
import { backend } from '@renderer/runtime/backend'
import { useAuthStore } from '@renderer/state/auth'
import { useSettingsStore } from '@renderer/state/settings'

const props = defineProps<{ item: MsgItemElem, messageId: string | number, imageIndex: number, own: boolean, cached: boolean }>()
defineEmits<{ loaded: [event: Event], preview: [event: MouseEvent] }>()
const settings = useSettingsStore()
const auth = useAuthStore()
const source = computed(() => imageSource(props.item))
const src = ref('')
const loading = ref(false)
const failed = ref(false)
let generation = 0
let recovering = false

async function fromCache() {
    if (settings.sysConfig.disable_local_history_image_cache || !settings.sysConfig.enable_local_history || backend.type !== 'tauri') return
    const account = auth.loginInfo.uin
    let hit = props.own ? await dbGetImage(account, sentImageKey(props.messageId, props.imageIndex)) : null
    const url = source.value
    if (!hit && url?.startsWith('http')) hit = await dbGetImage(account, await hashUrl(url))
    if (hit) return 'data:' + hit.mimeType + ';base64,' + hit.data
    return undefined
}

async function resolveImage(token: number, afterError: boolean) {
    const initial = source.value
    const file = props.item.file
    let next = ''
    loading.value = true
    try {
        if (initial?.startsWith('data:image/') && !afterError) next = initial
        else if (props.cached || afterError || !initial) next = await fromCache() ?? ''
        if (token !== generation) return
        if (!next && initial && !afterError) next = backend.proxyUrl(initial)
        if (!next && typeof file === 'string' && !/^(base64:|data:|https?:)/i.test(file)) {
            recovering = true
            const response = await Connector.callRawApi('get_image', { file }, 10000)
            const image = response?.data
            if (image) {
                const url = imageSource({ type: 'image', ...image })
                next = url ? backend.proxyUrl(url) : image.base64 ? 'data:image/png;base64,' + image.base64 : ''
            }
        }
    } catch {
        next = ''
    } finally {
        if (token === generation) {
            src.value = next
            failed.value = !next
            loading.value = false
        }
    }
}
function retry() {
    recovering = false
    failed.value = false
    void resolveImage(++generation, false)
}
function recover() {
    src.value = ''
    if (recovering) { failed.value = true; return }
    recovering = true
    void resolveImage(++generation, true)
}
watch(() => [source.value, props.item.file, props.cached, props.messageId, settings.sysConfig.opt_no_auto_load_image], (_, __, cleanup) => {
    cleanup(() => { generation++ })
    src.value = ''
    failed.value = false
    loading.value = false
    if (!settings.sysConfig.opt_no_auto_load_image || (props.own && source.value?.startsWith('data:image/'))) retry()
}, { immediate: true })
</script>
