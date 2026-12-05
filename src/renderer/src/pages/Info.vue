<!--
 * @FileDescription: 群 / 好友信息页面
 * @Author: Stapxs
 * @Date: missing
 * @Version: 1.0
-->

<template>
    <div v-if="tags.openChatInfo"
        class="chat-info-pan">
        <div class="ss-card chat-info">
            <header>
                <span v-if="chat.show.type === 'group'">{{ $t('群资料') }}</span>
                <span v-if="chat.show.type === 'user'">{{ $t('好友') }}</span>
                <font-awesome-icon :icon="['fas', 'xmark']" @click="closeChatInfoPan" />
            </header>
            <div :class="'chat-info-base ' + chat.show.type">
                <div>
                    <img :src="chat.show.avatar">
                    <div>
                        <a>{{ chat.show.name }}</a>
                        <span>{{ chat.show.id }}</span>
                    </div>
                    <div style="display: flex;align-items: center;justify-content: center;cursor: pointer;"
                        @click="copyText(chat.show.id)">
                        <font-awesome-icon :icon="['fas', 'copy']" />
                    </div>
                </div>
                <div v-if="chat.show.type === 'group'"
                    v-show="Object.keys(chat.info.group_info).length > 0">
                    <header>
                        <span>{{ $t('介绍') }}</span>
                    </header>
                    <span v-html=" chat.info.group_info.gIntro === undefined || chat.info.group_info.gIntro === '' ?
                        $t('群主很懒，还没有群介绍哦～') : chat.info.group_info.gIntro" />
                    <div class="tags">
                        <div v-for="item in chat.info.group_info.tags" :key="item.md">
                            {{ item.tag }}
                        </div>
                    </div>
                </div>
                <div v-else-if="chat.show.type === 'user'">
                    <header v-if="chat.info.user_info.qid">
                        <span>QID</span>
                    </header>
                    <span v-if="chat.info.user_info.qid">{{ chat.info.user_info.qid }}</span>
                    <header>
                        <span>{{ $t('等级') }}</span>
                    </header>
                    <span>{{ qqLevelToEmoji(chat.info.user_info.qqLevel) }}</span>
                    <header v-if="chat.info.user_info.regTime">
                        <span>{{ $t('注册时间') }}</span>
                    </header>
                    <span v-if="chat.info.user_info.regTime">{{ Intl.DateTimeFormat(trueLang, { year: 'numeric' })
                        .format(new Date(chat.info.user_info.regTime * 1000)) }}</span>
                    <header>
                        <span>{{ $t('签名') }}</span>
                    </header>
                    <span>{{ chat.info.user_info.longNick ? chat.info.user_info.longNick : $t("这个人很懒什么都没有写～") }}</span>
                    <header>
                        <span>{{ $t('其他信息') }}</span>
                    </header>
                    <div class="outher">
                        <span v-if="chat.info.user_info.birthday_year">{{ $t('生日') }}:
                            <span>
                                {{ Intl.DateTimeFormat(trueLang, {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                }).format(new Date(
                                    `${chat.info.user_info.birthday_year}-${
                                        chat.info.user_info.birthday_month}-${
                                        chat.info.user_info.birthday_day}`,
                                )) }}
                            </span>
                        </span>
                        <span v-if="chat.info.user_info.country">{{ $t('地区') }}:
                            <span>
                                {{
                                    `${chat.info.user_info.country}-${
                                        chat.info.user_info.province}-${
                                        chat.info.user_info.city}`
                                }}
                            </span>
                        </span>
                    </div>
                    <!-- <template v-if="!chat.show.temp">
                        <header>
                            <span>{{ $t('设置') }}</span>
                        </header>
                        <OptInfo
                            :type="'number'"
                            :chat="chat" />
                    </template> -->
                </div>
            </div>
            <BcTab v-if="chat.show.type === 'group'"
                class="chat-info-tab">
                <div :name="$t('成员')">
                    <div class="search-view">
                        <label for="info-member-search" class="sr-only">{{ $t('搜索成员') }}</label>
                        <input id="info-member-search" v-model="memberQuery" :placeholder="$t('搜索群名片、昵称或 QQ 号')">
                    </div>
                    <p v-if="memberQuery && !filteredMembers.length" class="member-empty">{{ $t('没有找到匹配的群成员') }}</p>
                    <RecycleScroller
                        v-slot="{ item }"
                        class="member-scroller"
                        :items="filteredMembers"
                        :item-size="60"
                        key-field="user_id">
                        <div class="member-item edit">
                            <img alt="nk" loading="lazy"
                                :src="`https://q1.qlogo.cn/g?b=qq&s=0&nk=${item.user_id}`">
                            <div>
                                <a @click="startChat(item)">{{
                                    item.card ? item.card : item.nickname
                                }}</a>
                                <font-awesome-icon v-if="item.role === 'owner'" :icon="['fas', 'crown']" />
                                <font-awesome-icon v-if="item.role === 'admin'" :icon="['fas', 'star']" />
                            </div>
                            <!-- 在手机端戳 id 就能触发 -->
                            <span @click="moreConfig(item)">{{ item.user_id }}</span>
                            <font-awesome-icon v-if="canEditMember(item.role)" :icon="['fas', 'wrench']" @click="moreConfig(item)" />
                            <font-awesome-icon v-else :icon="['fas', 'copy']" @click="copyText(item.user_id)" />
                        </div>
                    </RecycleScroller>
                </div>
                <div :name="$t('公告')">
                    <div class="bulletins">
                        <BulletinBody
                            v-for="(item, index) in chat.info.group_notices ?? []"
                            :key="'bulletins-' + index"
                            :data="item"
                            :index="Number(index)" />
                    </div>
                    <div v-if="!chat.info.group_notices || chat.info.group_notices.length === 0"
                        style="text-align: center; padding: 20px; color: var(--color-text-3);">
                        {{ $t('这里还没有公告哦~') }}
                    </div>
                </div>
                <div :name="$t('文件')">
                    <div
                        class="group-files">
                        <div v-for="item in chat.info.group_files"
                            :key="'file-' + (item.folder_id ?? item.file_id)">
                            <FileBody :chat="chat" :item="item" />
                        </div>
                    </div>
                    <div v-if="!chat.info.group_files || chat.info.group_files.length === 0"
                        style="text-align: center; padding: 20px; color: var(--color-text-3);">
                        {{ $t('一点文件都没有耶——') }}
                    </div>
                </div>
                <div :name="$t('设置')">
                    <div style="padding: 0 20px">
                        <OptInfo :type="'group'" :chat="chat"
                            @update_mumber_card="updateMumberCard" />
                    </div>
                </div>
            </BcTab>
            <div :class="'ss-card user-config' + (Object.keys(showUserConfig).length > 0 ? ' show' : '')">
                <div>
                    <img alt="nk" :src="`https://q1.qlogo.cn/g?b=qq&s=0&nk=${showUserConfig.user_id}`">
                    <div>
                        <a>{{ showUserConfig.card || showUserConfig.nickname }}</a>
                        <span>{{ showUserConfig.user_id }}</span>
                    </div>
                    <font-awesome-icon
                        style="margin-right: 20px;"
                        :icon="['fas', 'copy']"
                        @click="copyText(showUserConfig.user_id)" />
                    <font-awesome-icon :icon="['fas', 'angle-down']" @click="showUserConfig = {}" />
                </div>
                <div>
                    <header>{{ $t('成员信息') }}</header>
                    <div class="opt-item">
                        <font-awesome-icon :icon="['fas', 'clipboard-list']" />
                        <div>
                            <label for="info-member-card">{{ $t('群名片') }}</label>

                        </div>
                        <input id="info-member-card" v-model="showUserConfigRaw.card"
                            style="width: 50%"
                            class="ss-input"
                            type="text"
                            @change="updateMumberCard($event, showUserConfig)">
                    </div>
                    <div v-if="chat.info.me_info.role === 'owner'" class="opt-item">
                        <font-awesome-icon :icon="['fas', 'clipboard-list']" />
                        <div>
                            <label for="info-member-title">{{ $t('成员头衔') }}</label>

                        </div>
                        <input id="info-member-title" v-model="showUserConfigRaw.title"
                            style="width: 50%"
                            class="ss-input"
                            type="text"
                            @change="updateMumberTitle($event, showUserConfig)">
                    </div>
                    <template v-if="(chat.info.me_info.role === 'owner' && showUserConfig.role != 'owner') || (chat.info.me_info.role === 'admin' && showUserConfig.role === 'member')">
                        <header>{{ $t('操作') }}</header>
                        <div class="opt-item">
                            <font-awesome-icon :icon="['fas', 'clipboard-list']" />
                            <div>
                                <label for="info-member-ban-min">{{ $t('禁言成员') }}</label>
                                <span>{{
                                    $t('时长（分钟）')
                                }}</span>
                            </div>
                            <input id="info-member-ban-min" v-model="mumberInfo.banMin"
                                style="width: 50%"
                                class="ss-input"
                                type="number" min="1" max="43200" step="1">
                            <button type="button" class="ss-button" :disabled="!validBanMinutes || managing"
                                @click="setMute(mumberInfo.banMin)">{{ $t('禁言') }}</button>
                            <button v-if="getBanTimeMin(showUserConfig.shut_up_timestamp) > 0" type="button"
                                class="ss-button" :disabled="managing" @click="setMute(0)">{{ $t('解除禁言') }}</button>
                        </div>
                        <button class="ss-button"
                            :disabled="managing" @click="confirmRemoval">
                            {{ $t('移出群聊') }}
                        </button>
                    </template>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import app, { i18n } from '@renderer/main'
import BulletinBody from '@renderer/components/BulletinBody.vue'
import FileBody from '@renderer/components/FileBody.vue'
import OptInfo from './options/OptInfo.vue'
import { Tab as BcTab } from 'vue3-bcui'
import { RecycleScroller } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css'

import { Connector } from '@renderer/function/connect'
import { PopInfo, PopType } from '@renderer/function/base'
import { computed, watch, ref, nextTick } from 'vue'
import { getOneBotResponseError } from '@renderer/function/utils/fileTransferUtil'
import { getTrueLang } from '@renderer/function/utils/systemUtil'
import { useAuthStore } from '@renderer/state/auth'
import { useContactStore } from '@renderer/state/contact'
import { useChatStore } from '@renderer/state/chat'
import { useUIStore } from '@renderer/state/ui'
import {
    UserFriendElem,
    UserGroupElem,
} from '@renderer/function/elements/information'
import { qqLevelToEmoji } from '@renderer/function/utils/msgUtil'

defineOptions({ name: 'ViewInfo' })

const authStore = useAuthStore()
const contactStore = useContactStore()
const chatStore = useChatStore()
const uiStore = useUIStore()

const props = defineProps<{
    tags: any
    chat: any
}>()

const emit = defineEmits<{
    close: []
}>()

const { t: $t } = i18n.global

// Constants
const trueLang = getTrueLang()

// Reactive state
const memberQuery = ref('')
const managing = ref(false)
const filteredMembers = computed(() => {
    const query = memberQuery.value.trim().toLowerCase()
    const members = props.chat.info.group_members
    if (!query) return members
    return members.filter((item: any) => [item.card, item.nickname, item.user_id]
        .some(value => String(value ?? '').toLowerCase().includes(query)))
})
watch(() => props.chat.show.id, () => {
    memberQuery.value = ''
    showUserConfig.value = {}
})
const showUserConfig = ref<any>({})
const showUserConfigRaw = ref<any>({})
const mumberInfo = ref({
    banMin: 0,
})

const validBanMinutes = computed(() => Number.isInteger(mumberInfo.value.banMin) && mumberInfo.value.banMin >= 1 && mumberInfo.value.banMin <= 43200)

async function changeMember(action: string, member: any, params: Record<string, unknown>, onSuccess: () => void) {
    if (managing.value) return
    const groupId = props.chat.show.id
    managing.value = true
    try {
        const response = await Connector.callRawApi(action, { group_id: groupId, user_id: member.user_id, ...params })
        const error = getOneBotResponseError(response)
        if (error) throw new Error(error)
        if (props.chat.show.id === groupId) onSuccess()
        new PopInfo().add(PopType.INFO, $t('操作成功'), true)
    } catch (error) {
        new PopInfo().add(PopType.ERR, $t('操作失败') + '：' + (error as Error).message)
        if (showUserConfig.value === member) showUserConfigRaw.value = { ...member }
    } finally {
        managing.value = false
    }
}

function confirmRemoval() {
    const member = showUserConfig.value
    const groupId = props.chat.show.id
    uiStore.popBoxList.push({
        title: $t('移出群聊'),
        html: '<span>' + $t('确定移出成员 {id}？', { id: String(Number(member.user_id)) }) + '</span>',
        button: [
            { text: $t('移出群聊'), fun: () => {
                uiStore.popBoxList.shift()
                if (props.chat.show.id !== groupId) return
                void changeMember('set_group_kick', member, {}, () => {
                    props.chat.info.group_members = props.chat.info.group_members.filter((item: any) => item.user_id !== member.user_id)
                    showUserConfig.value = {}
                })
            } },
            { text: $t('取消'), master: true, fun: () => uiStore.popBoxList.shift() },
        ],
    })
}

function copyText(text: any) {
    const popInfo = new PopInfo()
    app.config.globalProperties.$copyText(String(text)).then(
        () => {
            popInfo.add(PopType.INFO, $t('复制成功'), true)
        },
        () => {
            popInfo.add(PopType.ERR, $t('复制失败'), true)
        },
    )
}

function setMute(minutes: number) {
    if (minutes !== 0 && !validBanMinutes.value) return
    const member = showUserConfig.value
    void changeMember(authStore.jsonMap.ban_mumber?.name ?? 'set_group_ban', member, { duration: minutes * 60 }, () => {
        member.shut_up_timestamp = minutes ? Math.floor(Date.now() / 1000) + minutes * 60 : 0
    })
}

async function updateMumberCard(event: Event, member: any) {
    const input = event.target as HTMLInputElement
    const card = input.value
    if (member.card === card) return
    const groupId = props.chat.show.id
    await changeMember(authStore.jsonMap.set_group_nickname?.name ?? 'set_group_card', member, { card }, () => {
        member.card = card
        const row = props.chat.info.group_members.find((item: any) => String(item.user_id) === String(member.user_id))
        if (row) row.card = card
        if (String(member.user_id) === String(authStore.loginInfo.uin)) props.chat.info.me_info.card = card
    })
    if (props.chat.show.id === groupId && input.value === card) input.value = member.card ?? ''
}

function updateMumberTitle(event: Event, member: any) {
    const title = (event.target as HTMLInputElement).value
    if (member.title === title) return
    void changeMember(authStore.jsonMap.set_group_title?.name ?? 'set_group_special_title', member, { special_title: title }, () => { member.title = title })
}

function getBanTimeMin(endTime: number) {
    // endTime 可能是精确到秒的时间戳
    if(endTime < 10000000000) {
        endTime *= 1000
    }
    const now = new Date().getTime()
    const time = endTime - now
    if (time > 0) {
        return Math.floor(time / 1000 / 60)
    } else {
        return 0
    }
}

/**
 * 关闭面板
 */
function closeChatInfoPan() {
    showUserConfig.value = {}
    emit('close')
}

/**
 * 发起聊天
 */
function startChat(info: any) {
    // 如果是自己的话就忽略
    if (info.user_id != authStore.loginInfo.uin) {

        // 检查这个人是不是好友
        let chat = contactStore.userList.find(
            (item: UserFriendElem & UserGroupElem) => {
                return item.user_id == info.user_id
            },
        )
        if (!chat) {
            // 创建一个临时聊天
            const user = {
                user_id: info.user_id,
                // 因为临时消息没有返回昵称
                nickname:
                    $t('临时会话'),
                remark: info.user_id,
                group_id: info.group_id,
                group_name: '',
            } as UserFriendElem & UserGroupElem
            chat = user
        }
        contactStore.baseOnMsgList.set(Number(info.user_id), chat)
        // 切换到这个聊天
        nextTick(() => {
            if (chat) {
                const item = document.getElementById(
                    'user-' + chat.user_id,
                )
                if (item) {
                    item.click()
                }
            }
        })
    }
}

function moreConfig(info: any) {
    if(canEditMember(info.role)) {
        showUserConfig.value = info
        showUserConfigRaw.value = JSON.parse(JSON.stringify(info))
        // 初始化一些内容
        mumberInfo.value.banMin = getBanTimeMin(info.shut_up_timestamp) || 10
    } else {
        copyText(info.user_id)
    }
}

function openMoreConfig(userId: number) {
    const member = props.chat.info.group_members.find((item: any) => String(item.user_id) === String(userId))
    if (member) moreConfig(member)
}
function confirmRemovalById(userId: number) {
    openMoreConfig(userId)
    if (String(showUserConfig.value.user_id) === String(userId)) confirmRemoval()
}
defineExpose({ openMoreConfig, confirmRemovalById })

function canEditMember(role: string) {
    return (
        props.chat.info.me_info.role === 'owner' ||
        (props.chat.info.me_info.role === 'admin'
         && role === 'member') // 管理员不能编辑群主
    )
}
</script>

<style scoped>
    .member-empty { margin: 12px 20px; color: var(--color-font-2); }
    .search-view {
        background: transparent !important;
        padding: 0 20px;
        margin-bottom: 10px;
    }
    .search-view > input {
        background: var(--color-card-1);
        border-radius: 7px;
        padding: 0 10px;
        height: 35px;
        width: 100%;
        border: 0;
    }

    div[name="成员"] {
        overflow: hidden;
    }
    /* 虚拟滚动容器样式 */
    .member-scroller {
        flex: 1;
        height: calc(100vh - 330px);
        min-height: 210px;
    }

    /* 成员项样式 */
    .member-item {
        transition: background 0.3s;
        margin: 0 20px -10px 20px;
        align-items: center;
        border-radius: 7px;
        cursor: pointer;
        display: flex;
        padding: 10px;
    }

    .member-item:hover {
        background: var(--color-card-1);
    }

    .member-item > img {
        border-radius: 100%;
        margin-right: 10px;
        height: 30px;
        width: 30px;
    }

    .member-item > div {
        overflow: hidden;
        align-items: center;
        display: flex;
        flex: 1;
    }

    .member-item > div > a {
        color: var(--color-font);
        white-space: nowrap;
        text-overflow: ellipsis;
        max-width: 80%;
        overflow: hidden;
        cursor: pointer;
    }

    .member-item > div > svg {
        color: var(--color-main);
        margin-left: 5px;
        height: 0.8rem;
    }

    .member-item > span {
        color: var(--color-font-2);
        transition: all .2s;
        opacity: 1;
    }

    .member-item.edit:hover > span {
        transform: translateX(-10px);
        opacity: 0;
    }

    .member-item > svg {
        color: var(--color-font-2);
        transition: all .2s;
        margin-right: -25px;
        margin-left: 10px;
        width: 15px;
        opacity: 0;
    }

    .member-item > svg:hover {
        color: var(--color-main);
    }

    .member-item.edit:hover > svg {
        margin-right: 5px;
        display: block;
        opacity: 1;
    }
</style>
<style>
    .tab-body {
        overflow: hidden !important;
        flex-direction: column;
        display: flex;
    }
    .tab-body > div {
        overflow: scroll;
        flex: 1;
    }
</style>
