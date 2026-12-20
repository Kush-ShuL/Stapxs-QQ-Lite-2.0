import { v4 as uuid } from 'uuid'
import { reactive } from 'vue'
import { i18n } from '@renderer/main'
import { useAuthStore } from '@renderer/state/auth'
import { useChatStore } from '@renderer/state/chat'
import { useContactStore } from '@renderer/state/contact'
import { PopInfo, PopType } from './base'
import { Connector, login } from './connect'
import { refreshFavicon } from './favicon'
import { getOneBotResponseError } from './utils/fileTransferUtil'
import { updateBaseOnMsgList } from './utils/msgUtil'
import { cacheRecentMessages, recentChatKey } from './utils/recentMessages'
import { resolveIncomingSession } from './utils/sessionUtil'

type PokeEvent = {
    user_id?: number | string
    sender_id?: number | string
    target_id?: number | string
    group_id?: number | string
    self_id?: number | string
    time?: number
    action?: string
    suffix?: string
    action_img_url?: string
    raw_info?: unknown[]
}

type PendingPoke = {
    key: string
    target: number
    notice?: PokeEvent
}

// A successful request and a self notification may arrive in either order.
const pending = new Set<PendingPoke>()

export async function requestPoke(userId: number) {
    const auth = useAuthStore()
    const { type, id } = useChatStore().chatInfo.show
    const self = Number(auth.loginInfo.uin)
    const peer = Number(id)
    const target = Number(userId)
    if (!self || !(peer > 0) || !(target > 0)) return
    const group = type === 'group'
    const map = auth.jsonMap?.poke
    const action = group ? map?.name ?? 'group_poke' : map?.private_name ?? 'friend_poke'
    const params = group ? { group_id: peer, user_id: target }
        : { user_id: peer, ...(target !== peer ? { target_id: target } : {}) }
    const job: PendingPoke = { key: recentChatKey(self, type, peer), target }
    pending.add(job)
    const server = login.address
    try {
        let response = await Connector.callRawApi(action, params, 10000)
        const unsupported = [1404, 10002].includes(Number(response?.retcode)) ||
            /unsupported|(?:action|api) not found|not (?:supported|implemented)|unknown action|不支持|未实现/i.test(response?.wording || response?.message || '')
        if (action !== 'send_poke' && unsupported && pending.has(job) && server === login.address &&
            self === Number(auth.loginInfo.uin) && (group || target === peer)) {
            response = await Connector.callRawApi('send_poke', params, 10000)
        }
        if (!pending.has(job) || server !== login.address || self !== Number(auth.loginInfo.uin)) return
        const error = getOneBotResponseError(response)
        if (error) throw new Error(error)
        job.notice = showPoke({ group_id: group ? peer : undefined, user_id: peer, sender_id: self, target_id: target })
    } catch {
        if (pending.has(job) && server === login.address && self === Number(auth.loginInfo.uin)) {
            new PopInfo().add(PopType.ERR, i18n.global.t('戳一戳发送失败'))
        }
    } finally {
        if (job.notice) setTimeout(() => pending.delete(job), 10000)
        else pending.delete(job)
    }
}

export function receivePoke(event: PokeEvent) {
    showPoke(event, true)
}

function showPoke(event: PokeEvent, fromServer = false) {
    const self = Number(useAuthStore().loginInfo.uin)
    if (!self || (event.self_id && Number(event.self_id) !== self)) return
    const group = Number(event.group_id) > 0
    const type = group ? 'group' : 'user'
    const sender = Number(event.sender_id || event.user_id)
    const target = Number(event.target_id)
    // SnowLuma uses user_id for the private conversation and sender_id for the actor.
    const privatePeer = event.sender_id && event.user_id && Number(event.user_id) !== self
        ? Number(event.user_id) : sender === self ? target : sender
    const peer = group ? Number(event.group_id) : privatePeer
    if (!(sender > 0 && target > 0 && peer > 0)) return
    const key = recentChatKey(self, type, peer)
    const details = {
        action: event.action, suffix: event.suffix, action_img_url: event.action_img_url,
        raw_info: Array.isArray(event.raw_info) ? event.raw_info : undefined,
    }
    if (fromServer && sender === self) {
        const job = [...pending].find(item => item.key === key && item.target === target)
        if (job) {
            pending.delete(job)
            if (job.notice) return Object.assign(job.notice, details)
        }
    }
    const notice = reactive({
        ...details, post_type: 'notice', notice_type: 'notify', sub_type: 'poke',
        message_id: 'poke-' + uuid(), time: Number(event.time) || Math.floor(Date.now() / 1000),
        group_id: group ? peer : undefined, user_id: sender, target_id: target, pokeMe: target === self,
    })
    const chat = useChatStore()
    const active = type === chat.chatInfo.show.type && peer === Number(chat.chatInfo.show.id)
    if (active) chat.messageList.push(notice)
    void cacheRecentMessages(key, [notice])
    if (sender !== self && target !== self) return notice
    const contacts = useContactStore()
    const session = contacts.baseOnMsgList.get(peer) ?? resolveIncomingSession(contacts.userList, peer, group)
    session.raw_msg = session.raw_msg_base = i18n.global.t(target === self ? '戳了戳你' : '戳一戳')
    session.time = notice.time * 1000
    if (!active && target === self && sender !== self && !session.new_msg) {
        session.new_msg = true
        contacts.newMsgCount++
        refreshFavicon()
    }
    contacts.baseOnMsgList.set(peer, session)
    updateBaseOnMsgList()
    return notice
}
