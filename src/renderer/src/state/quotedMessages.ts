import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { Connector, login } from '@renderer/function/connect'
import { normalizeMessagesForPreview } from '@renderer/function/msg'
import { buildMsgList } from '@renderer/function/utils/msgUtil'
import { dbGetMessage } from '@renderer/function/utils/localHistoryUtil'
import { readRecentMessages, recentChatKey } from '@renderer/function/utils/recentMessages'
import { belongsToSession, findQuotedMessage, QuotedMessageLoader, QuoteRequestError, requestQuotedMessage } from '@renderer/function/utils/quotedMessage'
import type { QuoteEntry } from '@renderer/function/utils/quotedMessage'
import { useAuthStore } from './auth'
import { useChatStore } from './chat'

export const useQuotedMessagesStore = defineStore('quoted-messages', () => {
    const authStore = useAuthStore()
    const chatStore = useChatStore()
    const cachedEntries = shallowRef(new Map<string, QuoteEntry>())
    const scopeVersion = ref(0)
    const canLoad = computed(() => Boolean(authStore.loginInfo.uin) && Boolean(chatStore.chatInfo.show.id))
    const canRequest = computed(() => canLoad.value && login.status && Boolean(authStore.jsonMap))

    async function historyPage(messageId: string | number, isActive: () => boolean): Promise<any[]> {
        const { type, id } = chatStore.chatInfo.show
        const session = { type, id, selfId: authStore.loginInfo.uin }
        const group = type === 'group'
        const map = authStore.jsonMap.message_list
        const response = await Connector.callRawApi(group ? map.name : map.private_name ?? map.name, {
            [group ? 'group_id' : 'user_id']: id, message_id: messageId, count: 20,
        }, 10000)
        if (!isActive() || response?.status !== 'ok') return []
        const messages = await normalizeMessagesForPreview(response)
        return messages.filter(message => belongsToSession(message, session))
    }

    const loader = new QuotedMessageLoader(async (id, isActive) => {
        if (!canLoad.value) throw new QuoteRequestError('unavailable')
        const { id: peer, type } = chatStore.chatInfo.show
        const selfId = authStore.loginInfo.uin
        const session = { id: peer, type, selfId }
        const recent = await readRecentMessages(recentChatKey(selfId, type, peer))
        if (!isActive()) return null
        const local = findQuotedMessage(recent, id) ??
            await dbGetMessage(selfId, Number(peer), type === 'group' ? 'group' : 'private', id)
        if (!isActive()) return null
        if (local?.notice_type?.includes('recall')) return { ...local, revoke: true }
        if (local?.sender && Array.isArray(local.message)) return local
        if (!canRequest.value) throw new QuoteRequestError('unavailable')
        return requestQuotedMessage({
            id,
            session,
            action: authStore.jsonMap?.get_message?.name ?? 'get_msg',
            call: (action, params, timeout) => Connector.callRawApi(action, params, timeout),
            normalize: raw => normalizeMessagesForPreview(buildMsgList([raw])),
            history: messageId => historyPage(messageId, isActive),
            isActive,
        })
    }, () => { cachedEntries.value = new Map(loader.entries) })

    // Synchronous invalidation also catches A -> B -> A within a single Vue tick.
    watch(() => [login.status, login.address, authStore.loginInfo.uin, authStore.jsonMap,
        chatStore.chatInfo.show, chatStore.chatInfo.show.type, chatStore.chatInfo.show.id], () => {
        loader.reset()
        scopeVersion.value++
    }, { flush: 'sync' })

    function localMessage(id: string | number) {
        const message = findQuotedMessage(chatStore.messageList, id)
        if (message?.notice_type?.includes('recall')) return { ...message, revoke: true }
        return Array.isArray(message?.message) && message.sender ? message : undefined
    }

    function entry(id: string | number) {
        // Subscribe to cache snapshots without making message objects deep reactive.
        const cached = cachedEntries.value.get(String(id))
        if (cached?.message?.revoke) return cached
        const local = localMessage(id)
        return local ? { status: 'ready' as const, message: local } : cached
    }

    function load(id: string | number, retry = false) {
        const local = localMessage(id)
        if (local) return Promise.resolve(local)
        return loader.load(id, retry)
    }

    function revoke(id: string | number) { loader.revoke(id) }

    return { scopeVersion, canLoad, canRequest, entry, load, revoke, historyPage }
})
