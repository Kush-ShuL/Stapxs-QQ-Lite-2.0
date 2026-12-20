<!--
 * @FileDescription: 通知消息模板
 * @Author: Stapxs
 * @Date: 2022/12/04
 * @Version: 1.0
-->

<template>
    <div :id="'notice-' + id"
        class="note">
        <div v-if="data.notice_type && data.notice_type.indexOf('recall') >= 0" class="note-recall note-base">
            <a v-if="data.operator_id || data.user_id">{{ isMe(data.operator_id ?? data.user_id) ? $t('你') : getName(data.operator_id ?? data.user_id) }}</a>
            <span>{{ data.operator_id || data.user_id ? $t('撤回了一条消息') : $t('消息已撤回') }}</span>
            <div />
            <a
                v-if="data.originMsg"
                @click="$emit('reedit', data.originMsg)">
                {{ $t('重新编辑') }}
            </a>
        </div>
        <div v-else-if="data.notice_type == 'group_ban'" class="note-ban note-base">
            <template v-if="data.sub_type === 'ban'">
                <template v-if="isMe(data.user_id)">
                    <span>{{ $t('成员类型_admin') }}</span>
                    <a>&nbsp;{{ getName(data.operator_id) }}&nbsp;</a>
                    <span>{{ $t('禁言了你') }}</span>
                    <span>&nbsp;{{ fTime(data.duration) }}</span>
                </template>
                <template v-else>
                    <span>{{ $t('管理员禁言了') }}</span>
                    <a>&nbsp;{{ getName(data.user_id) }}&nbsp;</a>
                    <span>{{ fTime(data.duration) }}</span>
                </template>
            </template>
            <span v-else>{{
                $t('管理员解除了 {name} 的禁言', { name: isMe(data.user_id) ? $t('你') : getName(data.user_id)})
            }}</span>
        </div>
        <div v-else-if="data.sub_type === 'delete'" class="note-recall note-base">
            <span>{{ $t('这条消息迷失在虚空里了') }}</span>
            <div />
        </div>
        <div v-else-if="data.sub_type === 'poke'" ref="pokeNotice" class="note-notify note-base">
            <template v-for="(part, index) in pokeParts" :key="index">
                <span v-if="part.type === 'qq'">{{ part.text }}</span>
                <img v-else-if="part.type === 'img'" :src="part.text" alt="">
                <template v-else>{{ part.text }}</template>
            </template>
        </div>
        <div v-else-if="data.sub_type === 'time' && data.time != undefined"
            class="note-time note-base">
            <a>{{ Intl.DateTimeFormat(
                trueLang,
                getTimeConfig(new Date(data.time * 1000)),
            ).format(new Date(data.time * 1000))
            }}</a>
        </div>
    </div>
</template>

<script setup lang="ts">
    import { computed, ref, onMounted } from 'vue'
    import { i18n } from '@renderer/main'
    import { useAuthStore } from '@renderer/state/auth'
    import { useChatStore } from '@renderer/state/chat'
    import {
        getTimeConfig,
        getTrueLang,
    } from '@renderer/function/utils/systemUtil'
    import { backend } from '@renderer/runtime/backend'

    const $t = i18n.global.t

    const authStore = useAuthStore()
    const chatStore = useChatStore()

    defineOptions({ name: 'NoticeBody' })

    const props = defineProps(['data', 'id'])
    defineEmits(['reedit'])

    const trueLang = getTrueLang()
    const pokeNotice = ref<HTMLElement>()
    const pokeParts = computed(() => {
        const { user_id, target_id, raw_info, action, action_img_url, suffix } = props.data
        const ids = [user_id, target_id]
        const parts: { type: string, text: string }[] = []
        const name = (id: number) => ({ type: 'qq', text: isMe(id) ? $t('你') : String(getName(id)) })
        const image = (url?: string) => {
            if (url && /^https?:\/\//i.test(url)) parts.push({ type: 'img', text: backend.proxyUrl(url, true) })
        }
        if (Array.isArray(raw_info) && raw_info.filter(part => part?.type === 'qq').length === 2) {
            let index = 0
            for (const part of raw_info) {
                if (part?.type === 'qq') parts.push(name(ids[index++]))
                else if (part?.type === 'img') image(part.src)
                else if (part?.type === 'nor') parts.push({ type: 'text', text: part.txt })
            }
        } else {
            parts.push(name(user_id), { type: 'text', text: action || $t('戳了戳') })
            image(action_img_url)
            parts.push(name(target_id), { type: 'text', text: suffix || '' })
        }
        return parts
    })

    function isMe(id: number) {
        return String(authStore.loginInfo.uin) === String(id)
    }

    function getName(id: number) {
        if (chatStore.chatInfo.show.type !== 'group') return chatStore.chatInfo.show.name || id
        const member = chatStore.chatInfo.info.group_members.find(item => String(item.user_id) === String(id))
        return member?.card || member?.nickname || id
    }

    function fTime(time: number) {
        // 将秒数转换为可阅读的时间，最大单位天
        const day = Math.floor(time / 86400)
        const hour = Math.floor((time % 86400) / 3600)
        const minute = Math.floor((time % 3600) / 60)
        const second = time % 60

        let back = ''
        if (day > 0) {
            back += `${day} ${$t('天')} `
        }
        if (hour > 0) {
            back += `${hour} ${$t('小时')} `
        }
        if (minute > 0) {
            back += `${minute} ${$t('分钟')} `
        }
        if (second > 0) {
            back += `${second} ${$t('秒')} `
        }
        return back
    }

    onMounted(() => {
        if (!pokeNotice.value || !props.data.pokeMe || props.data !== chatStore.messageList.at(-1)) return
        if (Date.now() - Number(props.data.time) * 1000 > 5000) return
        pokeNotice.value.animate([
            { transform: 'translateX(0)' }, { transform: 'translateX(-6px)' },
            { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' },
            { transform: 'translateX(0)' },
        ], 360)
    })
</script>
