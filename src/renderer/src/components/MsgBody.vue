<!--
 * @FileDescription: 消息模板
 * @Author: Stapxs
 * @Date:
 *      2022/08/03
 *      2022/12/12
 * @Version:
 *      1.0 - 初始版本
 *      1.5 - 重构为 ts 版本，代码格式优化
-->

<template>
    <div :id="(idPrefix ?? 'chat-') + data.message_id"
        ref="msgMain"
        v-menu.prevent="event => $emit('showMenu', event, data)"
        :class="[
            'message', type ?? '',
            { 'revoke': data.revoke },
            { 'me': isMe && type != 'body' },
            { 'selected': selected },
            { 'right': settingsStore.sysConfig.opt_ind_message === true && type != 'body' },
            { 'body-only': type == 'body' }
        ]"
        :data-raw="getMsgRawTxt(data)"
        :data-sender="data.sender.user_id"
        :data-time="data.time"
        @mouseleave="hiddenUserInfo">
        <template v-if="type != 'body'">
            <img
                v-user-tooltip="() => getUserById(data.sender.user_id)"
                name="avatar"
                :src="'https://q1.qlogo.cn/g?b=qq&s=0&nk=' + data.sender.user_id"
                :alt="senderName"
                @dblclick="sendPoke">
        </template>
        <div class="message-body" :class="{ 'super-face': isSuperFaceMsg(), me: isMe && !type, right: type !== 'body' && settingsStore.sysConfig.opt_ind_message === true }">
            <header v-if="type != 'body'">
                <template v-if="chatStore.chatInfo.show.type == 'group'">
                    <span v-if="senderInfo && isRobot(senderInfo.user_id)" class="robot">{{ $t('机器人') }}</span>
                    <span v-if="senderInfo?.role == 'owner'" class="owner">{{ $t('群主') }}</span>
                    <span v-else-if="senderInfo?.role == 'admin'" class="admin">{{ $t('管理员') }}</span>
                    <span v-if="senderInfo?.title && senderInfo?.title != ''">{{ senderInfo?.title.replace(/[\u202A-\u202E\u2066-\u2069]/g, '') }}</span>
                </template>
                <span v-if="isDev && data._from_local_db" class="dev-local-tag">
                    {{ $t('本地') }}
                </span>
                <a>{{ senderName }}</a>
                <small v-if="data.fake_msg" class="send-status" :class="{ failed: data.send_failed }">
                    {{ data.send_failed ? $t('发送失败') : $t('发送中') }}
                </small>
                <a v-if="selected && data.time != null && Number.isFinite(Number(data.time))" class="time">
                    {{ Intl.DateTimeFormat(trueLang, {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: 'numeric',
                        minute: 'numeric',
                        second: 'numeric',
                    }).format(getViewTime(getViewTime(data.time))) }}
                </a>
            </header>
            <div v-move="moveOptions"
                @v-move-left.prevent="$emit('leftMove', data)"
                @v-move-right.prevent="$emit('rightMove', data)">
                <!-- 消息体 -->
                <template v-if="data.message.length === 0">
                    <span class="msg-text" style="opacity: 0.5">{{ $t('空消息') }}</span>
                </template>
                <!-- 超级表情 -->
                <template v-else-if="isSuperFaceMsg()">
                    <div class="msg-img face lottie-face alone">
                        <LazyLottie
                            :animation-link="Emoji.get(Number(data.message[0].id))!.superValue!"
                            :title="Emoji.get(Number(data.message[0].id))!.description" />
                    </div>
                </template>
                <template v-else>
                    <div v-for="(item, index) in data.message"
                        :key="index + '-' + item.type"
                        :class="View.isMsgInline(item.type) ? 'msg-inline' : ''">
                        <div v-if="item.type === undefined" />
                        <span v-else-if="isDebugMsg" class="msg-text">{{ item }}</span>
                        <InlineKeyboard v-else-if="item.type === 'inline_keyboard' || item.type === 'keyboard'"
                            :segment="item" :message="data" :interactive="botInteractive"
                            @command="(text, enter, reply) => emit('botCommand', text, enter, reply, data)" />
                        <JsonSegComp v-else-if="item.type === 'json'" :data="item.data" />
                        <XmlSegComp v-else-if="item.type === 'xml'" :id="data.message_id" :item="item.data" />
                        <template v-else-if="item.type == 'text'">
                            <div v-if="hasMarkdown()" class="msg-md-title" />
                            <span v-else v-show="item.text !== ''"
                                class="msg-text" @click="textClick" v-html="textIndex[index]" />
                        </template>
                        <div v-else-if="item.type == 'markdown'" v-once
                            :id="getMdHTML(item.content, 'msg-md-' + data.message_id)"
                            class="msg-md" />
                        <MessageImage v-else-if="item.type === 'image' || item.type === 'mface'"
                            :item="item" :message-id="data.message_id"
                            :own="type !== 'merge' && String(authStore.loginInfo.uin) === String(data.sender.user_id)" :cached="!!data._from_local_db"
                            :image-index="imageIndices[Number(index)]"
                            :class="[imgStyle(data.message.length, Number(index), isFace(item) || item.type === 'mface' || item.file === 'marketface'),
                                { 'msg-mface': item.type === 'mface' || item.file === 'marketface' }]"
                            @loaded="imageLoaded" @preview="imgClick(item.url, $event)" />
                        <template v-else-if="item.type == 'face'">
                            <EmojiFace :emoji="Emoji.get(Number(item.id))" class="msg-face" />
                        </template>
                        <span v-else-if="item.type == 'bface'"
                            style="font-style: italic; opacity: 0.7">
                            [ {{ $t('图片') }}：{{ item.text }} ]
                        </span>
                        <div v-else-if="item.type == 'at'"
                            :class="getAtClass(item.qq)">
                            <a v-user-tooltip="() => getAtMember(item.qq)"
                                :data-id="item.qq"
                                :data-group="data.group_id">
                                {{ getAtName(item) }}
                            </a>
                        </div>
                        <div
                            v-else-if="item.type == 'file'" :class="'msg-file' + (isMe ? ' me' : '')">
                            <div>
                                <div>
                                    <a>
                                        <font-awesome-icon :icon="['fas', 'file']" />
                                        {{ chatStore.chatInfo.show.type == 'group' ? $t('群文件') : $t('离线文件') }}
                                    </a>
                                    <p>{{ loadFileBase( item, item.name ?? item.file_name, data.message_id) }}</p>
                                </div>
                                <i>{{ getSizeFromBytes(item.size ?? item.file_size) }}</i>
                            </div>
                            <div>
                                <button type="button" class="file-download" @click.stop="downloadFile(item, data.message_id)">
                                    {{ $t('下载') }}
                                </button>
                            </div>
                            <div v-if="data.fileView && Object.keys(data.fileView).length > 0"
                                class="file-view">
                                <img v-if="['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(data.fileView.ext)"
                                    :src="data.fileView.url" @click="preImgClick(data.fileView.url)">
                                <video v-else-if="['mp4', 'avi', 'mkv', 'flv'].includes(data.fileView.ext)"
                                    playsinline controls preload="metadata">
                                    <source :src="data.fileView.url"
                                        :type="'video/' + data.fileView.ext">
                                    现在还有不支持 video tag 的浏览器吗？
                                </video>
                                <span v-else-if="['txt', 'md'].includes(data.fileView.ext) && (item.size ?? item.file_size) < 2000000" class="txt">
                                    <a>&gt; {{ item.name }} - {{ $t('文件预览') }}</a>
                                    {{ data.fileView.txt }}
                                </span>
                            </div>
                        </div>
                        <div v-else-if="item.type == 'video'"
                            class="msg-video">
                            <video playsinline controls muted
                                autoplay>
                                <source :src="item.url"
                                    type="video/mp4">
                                现在还有不支持 video tag 的浏览器吗？
                            </video>
                        </div>
                        <template v-else-if="item.type == 'record'">
                            <VoiceMsg
                                :item="item"
                                :message-id="String(data.message_id)"
                                :is-me="isMe" />
                        </template>
                        <template v-else-if="item.type == 'forward'">
                            <div class="msg-raw-forward" role="button" tabindex="0"
                                :aria-busy="openingForward === item"
                                @click.stop="openMerge(item)" @keydown.enter.stop.prevent="openMerge(item)" @keydown.space.stop.prevent="openMerge(item)">
                                <span>{{ $t('合并转发消息') }}</span>
                                <div class="forward-msg">
                                    <template v-if="Array.isArray(item.content) && item.content[0]?.message">
                                        <div v-for="(i, indexItem) in item.content.slice(0, 3)"
                                            :key="'raw-forward-' + indexItem">
                                            {{ i.sender?.card || i.sender?.nickname || i.nickname }}:
                                            {{ getMsgRawTxt(i) }}
                                        </div>
                                    </template>
                                </div>
                                <div>
                                    <span v-if="openingForward === item">{{ $t('加载中') }}</span>
                                    <span v-else-if="failedForward === item">{{ $t('加载失败') }}，{{ $t('点击重试') }}</span>
                                    <span v-else-if="item.content?.length && Array.isArray(item.content)">
                                        {{ $t('查看 {count} 条转发消息', { count: item.content.length }) }}
                                    </span>
                                    <span v-else>
                                        {{ $t('聊天记录') }}
                                    </span>
                                </div>
                            </div>
                        </template>
                        <template v-else-if="item.type == 'reply'">
                            <QuotePreview v-if="type != 'body'" :message-id="replyTargetId(item)"
                                :context-messages="contextMessages"
                                :source-id="data.message_id" :is-me="isMe && type != 'merge'"
                                :remote="type != 'merge'"
                                @scroll-to-msg="(id, message) => $emit('scrollToMsg', id, message)" />
                        </template>
                        <div v-else-if="item.type == 'poke'" v-once :class="showPock()">
                            <font-awesome-icon class="poke-hand" style="margin-right: 5px;" :icon="['fas', 'fa-hand-point-up']" />
                            {{ $t('戳了戳你') }}
                        </div>
                        <span v-else class="msg-unknown">{{ '( ' + $t('不支持的消息') + ': ' + item.type + ' )' }}</span>
                    </div>
                </template>
                <!-- 链接预览框 -->
                <div v-if="!isDebugMsg && pageViewInfo && Object.keys(pageViewInfo).length > 0"
                    :class="'msg-link-view ' + linkViewStyle">
                    <template v-if="pageViewInfo.type == undefined">
                        <div :class="'bar' + (isMe ? ' me' : '')" />
                        <div>
                            <img v-if="pageViewInfo.img !== undefined"
                                :id="data.message_id + '-linkview-img'"
                                alt="预览图片"
                                title="查看图片"
                                :src="pageViewInfo.img"
                                @load="linkViewPicFin"
                                @error="linkViewPicErr"
                                @click="preImgClick(pageViewInfo.img)">
                            <div class="body">
                                <p v-show="pageViewInfo.site">
                                    {{ pageViewInfo.site }}
                                </p>
                                <span :href="pageViewInfo.url">{{
                                    pageViewInfo.title
                                }}</span>
                                <span>{{ pageViewInfo.desc }}</span>
                            </div>
                        </div>
                    </template>
                    <template v-else>
                        <!-- 特殊 URL 的预览 -->
                        <div v-if="pageViewInfo.type == 'bilibili'"
                            class="link-view-bilibili"
                            @click="openLink(pageViewInfo.url)">
                            <div class="user">
                                <img :src="backend.proxyUrl(pageViewInfo.data.owner.face)">
                                <span>{{ pageViewInfo.data.owner.name }}</span>
                                <a>{{ Intl.DateTimeFormat(trueLang, {
                                    year: 'numeric',
                                    month: 'numeric',
                                    day: 'numeric',
                                    hour: 'numeric',
                                    minute: 'numeric'
                                }).format(getViewTime(pageViewInfo.data.public)) }}</a>
                            </div>
                            <img :src="backend.proxyUrl(pageViewInfo.data.pic)">
                            <span>{{ pageViewInfo.data.title }}</span>
                            <a>{{ pageViewInfo.data.desc }}</a>
                            <div class="data">
                                <font-awesome-icon :icon="['fas', 'play']" />
                                {{ pageViewInfo.data.stat.view }}
                                <font-awesome-icon :icon="['fas', 'coins']" />
                                {{ pageViewInfo.data.stat.coin }}
                                <font-awesome-icon :icon="['fas', 'star']" />
                                {{ pageViewInfo.data.stat.favorite }}
                                <font-awesome-icon :icon="['fas', 'thumbs-up']" />
                                {{ pageViewInfo.data.stat.like }}
                            </div>
                        </div>
                        <div v-else-if="pageViewInfo.type == 'music163'" style="width: 100%;">
                            <div class="link-view-music163">
                                <div>
                                    <a>{{ pageViewInfo.data.info.name }}
                                        <a v-if="pageViewInfo.data.info.free != null">{{ $t('（试听）') }}</a>
                                    </a>
                                    <span>{{ pageViewInfo.data.info.author.join('/') }}</span>
                                </div>
                                <img :src="pageViewInfo.data.cover">
                                <font-awesome-icon
                                    :icon="['fas', 'play']"
                                    :class="{ light: pageViewInfo.data.cover_light }"
                                    @click="sendPlay({
                                        title: pageViewInfo.data.info.name,
                                        author: pageViewInfo.data.info.author,
                                        url: pageViewInfo.data.play_link,
                                        type: 'music163',
                                        cover: pageViewInfo.data.cover,
                                        free: pageViewInfo.data.info.free,
                                        time: pageViewInfo.data.info.time,
                                        data: pageViewInfo.data.id,
                                    })" />
                            </div>
                        </div>
                    </template>
                </div>
            </div>
        </div>
        <div v-if="data.emoji_like?.length"
            :class="'emoji-like' + (isMe ? ' me' : '')">
            <div class="emoji-like-body">
                <button v-for="info in data.emoji_like" :key="String(info.emoji_id)"
                    type="button" class="reaction-chip" :disabled="!canReact"
                    :aria-pressed="!!info.is_clicked" :title="Emoji.get(Number(info.emoji_id))?.description"
                    @click.stop="$emit('react', Number(info.emoji_id), data)">
                    <EmojiFace :emoji="Emoji.get(Number(info.emoji_id))" />
                    <span>{{ info.count }}</span>
                </button>
            </div>
        </div>
        <code style="display: none">{{ data.raw_message }}</code>
    </div>
</template>

<script setup lang="ts">
import { replyTargetId } from '@renderer/function/utils/quotedMessage'
import { isImageSegment } from '@renderer/function/utils/messageImage'
import Option from '@renderer/function/option'
import markdownit from 'markdown-it'

import { MsgBodyFuns as ViewFuns } from '@renderer/function/model/msg-body'
import { computed, toRaw, watch, nextTick, provide, inject, useTemplateRef, ref, shallowRef } from 'vue'
import type { MsgItemElem } from '@renderer/function/elements/information'
import { Connector } from '@renderer/function/connect'
import { loadForwardContent } from '@renderer/function/msg'
import { useSettingsStore } from '@renderer/state/settings'
import { Logger, LogType, PopInfo, PopType } from '@renderer/function/base'
import { getMsgRawTxt, pokeAnime } from '@renderer/function/utils/msgUtil'
import {
    isRobot,
    openLink,
    sendStatEvent,
	vMenu,
	vMove,
	VMoveOptions,
} from '@renderer/function/utils/appUtil'
import { vUserTooltip } from '@renderer/function/tooltip'
import {
    getForegroundToneGridFromImageUrl,
    getSizeFromBytes,
    getTrueLang,
    getViewTime } from '@renderer/function/utils/systemUtil'
import { linkView } from '@renderer/function/utils/linkViewUtil'
import { MenuEventData, MergeStackData } from '@renderer/function/elements/information'
import { backend } from '@renderer/runtime/backend'
import { i18n } from '@renderer/main'
import { useUIStore } from '@renderer/state/ui'
import { useAuthStore } from '@renderer/state/auth'
import { useContactStore } from '@renderer/state/contact'
import { useChatStore } from '@renderer/state/chat'

const uiStore = useUIStore()
const authStore = useAuthStore()
const contactStore = useContactStore()
const chatStore = useChatStore()
const settingsStore = useSettingsStore()
import Emoji from '@renderer/function/model/emoji'
import EmojiFace from './EmojiFace.vue'
import LazyLottie from './LazyLottie.vue'
import { Img } from '@renderer/function/model/img'
import MessageImage from './msg-component/MessageImage.vue'
import JsonSegComp from './msg-component/JsonSegComp.vue'
import XmlSegComp from './msg-component/XmlSegComp.vue'
import InlineKeyboard from './msg-component/InlineKeyboard.vue'
import VoiceMsg from './VoiceMsg.vue'
import QuotePreview from './QuotePreview.vue'
import { addDownloadTask } from './FileManager.vue'
import { addMusic, MusicInfo } from './MusicPlayer.vue'

type Msg = any
type IUser = any

defineOptions({ name: 'MsgBody' })

const $t = i18n.global.t

const {
    data,
    selected,
    type,
    globalMe,
    imageListHeader,
    idPrefix,
    contextMessages,
    canReact = false,
    botInteractive = false,
} = defineProps<{
    data: any
    selected?: boolean
    type?: 'merge' | 'body'
    globalMe?: string
    imageListHeader?: Img | undefined
    idPrefix?: string
    contextMessages?: any[]
    canReact?: boolean
    botInteractive?: boolean
}>()

provide('message-content', data)

const { viewer: viewerRef } = inject<{ viewer: any }>('viewer', { viewer: null })

const emit = defineEmits<{
    scrollToMsg: [...args: any[]]
    imageLoaded: [...args: any[]]
    sendPoke: [...args: any[]]
    react: [id: number, message: Msg]
    botCommand: [text: string, enter: boolean, reply: boolean, message: Msg]
    leftMove: [msg: Msg]
    rightMove: [msg: Msg]
    showMenu: [event: MenuEventData, msg: Msg]
}>()

const msgMain = useTemplateRef<HTMLDivElement>('msgMain')

const moveOptions: VMoveOptions<HTMLDivElement> = {
    moveHook: (_, move: number) => {
        const target = msgMain.value!
        target.style.transform = 'translateX(' + move + 'px)'
    },
    endHook: (_) => {
        const target = msgMain.value!

        target.style.transform = ''
        target.style.transition = 'all 0.3'
    },
    leftLimit: {
        value: uiStore.inch * 0.75,
        type: 'px'
    },
    rightLimit: {
        value: uiStore.inch * 0.75,
        type: 'px'
    },
    moveCondition: {
        minMove: {
            value: uiStore.inch * 0.5,
            type: 'px'
        }
    }
}

//#endregion

//#region == 响应式状态 ================================================================

const View = ViewFuns
const md = markdownit({ breaks: true })
const isMe = computed(() => globalMe ? globalMe === 'Y' : Number(authStore.loginInfo.uin) === Number(data.sender.user_id))
const isDev = import.meta.env.DEV
const isDebugMsg = Option.get('debug_msg')
const linkViewStyle = ref('')
const pageViewInfo = ref(undefined as { [key: string]: any } | undefined)
const gotLink = ref(false)
const inCurrentGroup = computed(() => chatStore.chatInfo.show.type === 'group' &&
    String(data.group_id) === String(chatStore.chatInfo.show.id) && type !== 'merge')
const senderInfo = computed(() => inCurrentGroup.value
    ? chatStore.chatInfo.info.group_members.find(member => String(member.user_id) === String(data.sender.user_id)) : undefined)
const senderName = computed(() => {
    const card = inCurrentGroup.value && isMe.value ? chatStore.ownGroupCard ?? data.sender.card : data.sender.card
    return card || data.sender.nickname || (isMe.value ? authStore.loginInfo.nickname : chatStore.chatInfo.show.name)
})
const trueLang = getTrueLang()
const textIndex = ref({} as { [key: string]: number })
const imageIndices = computed(() => {
    let ordinal = 0
    return data.message.map((segment: MsgItemElem) => isImageSegment(segment) ? ordinal++ : -1)
})

//#endregion

//#region == 工具函数 ================================================================

function getAtMember(id: number): IUser | number {
    const re = getUserById(id) ?? id
    return re
}
function getUserById(id: number): IUser | undefined {
    if (chatStore.chatInfo.show.type === 'group') {
        if (!chatStore.chatInfo.info.group_members) return id
        const user = chatStore.chatInfo.info.group_members.find((item: IUser) => item.user_id == id)
        if (user) return user
        else return id
    }else {
        const user = contactStore.userList.find((item: IUser) => item.user_id === id)
        if (user) return user
        else return id
    }
}

//#endregion

//#region == 方法函数 ================================================================


function getAtClass(who: number | string) {
    let back = 'msg-at'
    if (isMe.value && type != 'merge') {
        back += ' me'
    }
    if (authStore.loginInfo.uin == who || who == 'all') {
        back += ' atme'
    }
    return back
}

function getAtName(item: { [key: string]: any }) {
    if (item.qq == 'all') {
        return '@' + $t('全体成员')
    }
    if (item.text != undefined) {
        return item.text
    } else {
        for (let i = 0; i < chatStore.chatInfo.info.group_members.length; i++) {
            const user = chatStore.chatInfo.info.group_members[i]
            if (user.user_id == Number(item.qq)) {
                return ('@' + (user.card != '' && user.card != null? user.card: user.nickname))
            }
        }
        return '@' + item.qq
    }
}

function imgStyle(length: number, at: number, isFace: boolean) {
    let style = 'msg-img'
    if (type == 'body') {
        return style
    }
    if (isFace) {
        style += ' face'
    }
    if (length === 1) {
        return (style += ' alone')
    }
    if (at === 0) {
        return (style += ' top')
    }
    if (at === length - 1) {
        return (style += ' button')
    }
    return style
}

function imgClick(url: string, event: MouseEvent) {
    const image = event.currentTarget as HTMLImageElement
    const target = url && imageListHeader ? toRaw(imageListHeader).getBySrc(url) : undefined
    if (target && image.currentSrc === target.src) viewerRef?.value?.open(target)
    else if (image.currentSrc || url) viewerRef?.value?.open(new Img(backend.unProxyUrl(image.currentSrc || url)))
}


function preImgClick(img: string) {
    if (viewerRef?.value) {
        viewerRef.value.open(new Img(img))
    }
}

async function imageLoaded(event: Event) {
    const img = event.target as HTMLImageElement

    if(backend.isMobile() && img.src && !img.src.startsWith('data:')
        && img.dataset.type === 'image') {
        img.src = await backend.proxyImageUrl(img.src)
        return
    }

    const vh = document.documentElement.clientHeight || document.body.clientHeight
    const imgHeight = img.naturalHeight || img.height
    let imgWidth = img.naturalWidth || img.width

    const aspectRatio = imgHeight / imgWidth

    if (aspectRatio > 2.5) {
        img.classList.add('long-img')
        try {
            const picLight = ( await getForegroundToneGridFromImageUrl(backend.proxyUrl(img.src), 0.4))[1][1] === 'light'
            if(picLight) {
                img.classList.add('light')
            }
        } catch {
            // do nothing
        }
    } else {
        if (imgHeight > vh * 0.35)
            imgWidth = (imgWidth * (vh * 0.35)) / imgHeight
    }

    img.style.setProperty('--width', `${imgWidth}px`)
    emit('imageLoaded', img.offsetHeight)
}


async function parseText(index: number) {

    let text = data.message[index].text

    const logger = new Logger()
    text = ViewFuns.parseText(text)
    const filtedText = text.replace(/(.)(\1{10,})/g, '$1<span style="opacity:0.7;margin-right:10px;">...</span>')
    if(filtedText != text) {
        const style = 'display:block;margin-top:10px;opacity:0.7;cursor:pointer;'
        text = filtedText + '<a style="' + style +'" data-raw="' + text + '" onclick="this.parentNode.innerText = this.dataset.raw;return false;">' + $t('显示原始消息') + '</a>'
    }

    if(type == 'body') {
        textIndex.value[index] = text
        return
    }

    const reg = /(http|https):\/\/[\w\-_]+(\.[\w\-_]+)+([\w\-.,@?^=%&:/~+#]*[\w\-@?^=%&/~+#])?/gi
    text = text.replaceAll(reg, '<a href="" data-link="$&" onclick="return false">$&</a>')
    const linkList = text.match(reg)
    if (linkList !== null && !gotLink.value && !isDebugMsg) {
        queueMicrotask(async() => {
            gotLink.value = true
            const fistLink = linkList[0]
            let protocol = ''
            let domain = ''
            try {
                protocol = new URL(fistLink).protocol + '//'
                domain = new URL(fistLink).hostname
            } catch (ignore) {
                // ignore
            }
            sendStatEvent('link_view', { domain: domain })

            let linkData = null as any
            let finaLink = fistLink
            try {
                finaLink = await backend.call('Onebot', 'sys:getFinalRedirectUrl', true, fistLink)
                if(!finaLink) {
                    finaLink = fistLink
                }
            } catch(_) { /**/ }
            const showLinkList = {
                bilibili: ['bilibili.com', 'b23.tv', 'bili2233.cn', 'acg.tv'],
                music163: ['music.163.com', '163cn.tv'],
            }
            for (const key in showLinkList) {
                if (showLinkList[key].some((item: string) => finaLink.includes(item))) {
                    linkData = await linkView[key](finaLink)
                }
            }
            if(!linkData) {
                if (!backend.isWeb()) {
                    let html = await backend.call('Onebot', 'sys:getHtml', true, finaLink)
                    if(html) {
                        const headEnd = html.indexOf('</head>')
                        html = html.slice(0, headEnd)
                        const ogRegex = /<meta\s+property="og:([^"]+)"\s+content="([^"]+)"\s*\/?>/g
                        const ogTags = {} as {[key: string]: string}
                        let match: string[] | null
                        while ((match = ogRegex.exec(html)) !== null) {
                            ogTags[`og:${match[1]}`] = match[2]
                        }
                        linkData = ogTags
                    }
                } else {
                    const response = await fetch(`${import.meta.env.VITE_APP_LINK_VIEW}/${encodeURIComponent(fistLink)}`)
                    if(response.ok) {
                        const res = await response.json()
                        if (res.status === undefined && Object.keys(res).length > 0) {
                            linkData = res
                        }
                    }
                }
            }

            logger.add(LogType.DEBUG, 'Link View: ', linkData)
            if(linkData) {
                loadLinkPreview(protocol + domain, linkData)
            }
        })
    }
    textIndex.value[index] = text
}

function loadLinkPreview(domain: string, res: any) {
    const logger = new Logger()
    logger.debug('获取链接预览成功: ' + res['og:title'])
    if(res != undefined) {
        if (res.type == undefined) {
            if(Object.keys(res).length > 0) {
                let imgUrl = res['og:image']
                if (imgUrl && !imgUrl.startsWith('http') && !imgUrl.startsWith('www')) {
                    imgUrl = new URL(imgUrl.startsWith('/') ? imgUrl : '/' + imgUrl, domain).toString()
                }
                const pageData = {
                    site: res['og:site_name'] === undefined ? '' : res['og:site_name'],
                    title: res['og:title'] === undefined ? '' : res['og:title'],
                    desc: res['og:description'] === undefined ? '' : res['og:description'],
                    img: imgUrl,
                    link: res['og:url'],
                }
                pageViewInfo.value = pageData
            }
        } else {
            pageViewInfo.value = res
        }
    }
}

function linkViewPicFin() {
    const img = document.getElementById(
        data.message_id + '-linkview-img',
    ) as HTMLImageElement
    if (img !== null) {
        const w = img.naturalWidth
        const h = img.naturalHeight
        if (w > h) {
            linkViewStyle.value = 'large'
        }
    }
}
function linkViewPicErr() {
    if(pageViewInfo.value)
        pageViewInfo.value.img = undefined
}

function hiddenUserInfo() {
    if (chatStore.chatInfo.info.now_member_info !== undefined) {
        chatStore.chatInfo.info.now_member_info = undefined
    }
}

function downloadFile(fileData: any, message_id: string) {
    let name = authStore.jsonMap.file_download?.private_name
    if(chatStore.chatInfo.show.type == 'group') {
        name = authStore.jsonMap.file_download?.name
    }
    if (!name || !fileData.file_id) {
        if (/^https?:\/\//i.test(fileData.url ?? '')) {
            addDownloadTask({ fileName: fileData.name ?? fileData.file_name ?? $t('未知文件'), fileSize: Number(fileData.size ?? fileData.file_size ?? 0), filePath: '', url: fileData.url })
        } else new PopInfo().add(PopType.ERR, $t('获取文件下载地址失败'))
        return
    }
    Connector.send(name, {
        file_id: fileData.file_id,
        group_id: chatStore.chatInfo.show.type == 'group' ? chatStore.chatInfo.show.id : undefined,
    },
        'downloadFile_' + message_id + '_' + btoa(encodeURIComponent(fileData.name ?? fileData.file_name)),
    )
}

function textClick(event: Event) {
    const target = event.target as HTMLElement
    if (target.dataset.link) {
        const link = target.dataset.link
        openLink(link)
    }
}

function loadFileBase(
    fileData: any,
    name: string,
    message_id: string | number,
) {
    name ||= $t('未知文件')
    const ext = name.split('.').pop()?.toLowerCase()
    const msg = chatStore.messageList.find(
        (item) => item.message_id === message_id,
    )
    if (msg && ext && msg.fileView == undefined) {
        const list = [
            'jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp',
            'mp4', 'avi', 'mkv', 'flv',
            'txt', 'md',
        ]
        if (list.includes(ext)) {
            msg.fileView = {}
            let dlName = authStore.jsonMap.file_download?.private_name
            if(chatStore.chatInfo.show.type == 'group') {
                dlName = authStore.jsonMap.file_download?.name
            }
            if(dlName) {
                Connector.send(dlName, {
                    file_id: fileData.file_id,
                    group_id: chatStore.chatInfo.show.type == 'group' ? chatStore.chatInfo.show.id : undefined,
                },
                    'loadFileBase_' + data.message_id + '_' + ext,
                )
            }
        }
    }
    return name
}

async function loadTextPreview(url: string, view: any) {
    try {
        const response = await fetch(url)
        if (!response.ok) return
        const text = await response.text()
        view.txt = text.length > 300 ? text.slice(0, 300) + '…' : text
    } catch { /* The file is still available through the download action. */ }
}

watch(() => data.fileView?.url, url => {
    const view = data.fileView
    const file = data.message.find((item: any) => item.type === 'file')
    if (url && ['txt', 'md'].includes(view.ext) && Number(file?.size ?? file?.file_size) < 2000000) {
        void loadTextPreview(url, view)
    }
}, { immediate: true })

function hasMarkdown() {
    let hasMarkdown = false
    data.message.forEach((item: any) => {
        if (item.type === 'markdown') {
            hasMarkdown = true
        }
    })
    return hasMarkdown
}

function sendPoke() {
    emit('sendPoke', data.sender.user_id)
}

async function showPock() {
    if (data.message_id ==
        chatStore.messageList[chatStore.messageList.length - 1].message_id &&
        (new Date().getTime() - getViewTime(data.time)) / 1000 < 5) {
        let windowInfo = null as {
            x: number
            y: number
            width: number
            height: number
        } | null
        if (backend.isDesktop()) {
            windowInfo = await backend.call('Onebot', 'win:getWindowInfo', true)
        }
        const message = document.getElementById('chat-' + data.message_id)
        let item = document.getElementById('app')
        if (backend.isDesktop()) {
            item = message?.getElementsByClassName('poke-hand')[0] as HTMLImageElement
        }
        nextTick(() => {
            pokeAnime(item, windowInfo)
        })
    }
}

function isSuperFaceMsg() {
    if (settingsStore.sysConfig.use_super_face === false) return false
    if (data.message.length !== 1) return false
    const seg = data.message.at(0)
    if (seg.type !== 'face') return
    return Emoji.allSuperList.has(Number(seg.id))
}

function getMdHTML(str: string, id: string) {
    const html = md.render(str)
    const div = document.createElement('div')
    div.innerHTML = html
    const imgs = div.getElementsByTagName('img')
    for(let i=0; i<imgs.length; i++) {
        const img = imgs[i]
        const alt = img.getAttribute('alt')
        if(alt) {
            const size = alt.split('#')
            if(size.length == 3) {
                img.style.width = size[1]
                img.style.height = size[2]
            }
        }
    }
    const links = div.getElementsByTagName('a')
    for(let i=0; i<links.length; i++) {
        const link = links[i]
        const href = link.getAttribute('href')
        if(href) {
            link.setAttribute('data-link', href)
            link.setAttribute('href', '')
            link.onclick = (e) => {
                e.preventDefault()
                openLink(href)
            }
        }
    }

    setTimeout(() => {
        const body = document.getElementById(id)
        if(body) {
            body.innerHTML = ''
            body.appendChild(div)
        }
    }, 500)

    return id
}

function sendPlay(info: MusicInfo) {
    addMusic(info, 'current', true)
}

const openingForward = shallowRef<MsgItemElem>()
const failedForward = shallowRef<MsgItemElem>()

async function openMerge(seg: MsgItemElem) {
    if (openingForward.value === seg) return
    const session = chatStore.chatInfo.show
    const parent = chatStore.mergeMsgStack.at(-1)
    openingForward.value = seg
    failedForward.value = undefined
    try {
        const nodes = await loadForwardContent(seg, type === 'merge' ? undefined : data.message_id)
        if (openingForward.value !== seg || !msgMain.value?.isConnected || chatStore.chatInfo.show !== session ||
            chatStore.mergeMsgStack.at(-1) !== parent || !data.message.includes(seg)) return
        if (!nodes.length) {
            failedForward.value = seg
            return
        }
        seg.content = nodes
        const imageList: MergeStackData['imageList'] = []
        for (const node of nodes) {
            for (const image of node.message) {
                if (image.type === 'image' && image.url) imageList.push({
                    index: imageList.length, message_id: node.message_id, img_url: image.url,
                })
            }
        }
        chatStore.mergeMsgStack.push({ messageList: nodes, imageList, placeCache: 0, forwardMsg: data })
    } catch {
        if (openingForward.value === seg) failedForward.value = seg
    } finally {
        if (openingForward.value === seg) openingForward.value = undefined
    }
}

function isFace(item: any) {
    if (item.asface) return true
    else if (item.subType == 7) return true
    else if (item.subType == 1) return true
    else if (item.sub_type == 7) return true
    else if (item.sub_type == 1) return true
    return false
}

//#endregion

//#region == 生命周期 ================================================================

watch(() => data.message, segments => {
    segments.forEach((item: MsgItemElem, index: number) => { if (item.type === 'text') parseText(index) })
}, { immediate: true })


//#endregion
</script>
<style>
.send-status {
    font-size: 12px;
    color: var(--color-font-2);
    animation: show-send-status 0s 900ms backwards;
}
.send-status.failed { animation: none; color: var(--color-red, #bd4545); }
@keyframes show-send-status { from { visibility: hidden; } }
.file-download {
    font: inherit;
    cursor: pointer;
    border: 0;
    color: inherit;
    background: transparent;
    padding: 6px 10px;
}
    .dev-local-tag {
        display: inline-block;
        padding: 1px 7px !important;
        background: var(--color-card) !important;
        color: var(--color-font-2) !important;
    }
    .emoji-like {
        display: flex;
        width: 100%;
        padding-inline: 48px;
        box-sizing: border-box;
    }
    .emoji-like-body {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 4px;
    }
    .reaction-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        min-height: 26px;
        padding: 2px 8px;
        border: 0;
        border-radius: 9px;
        background: var(--color-card-1);
        color: var(--color-font-1);
        font: inherit;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
    }
    .reaction-chip:not(:disabled):hover { background: var(--color-card-2); }
    .reaction-chip[aria-pressed="true"] {
        background: color-mix(in srgb, var(--color-main) 18%, var(--color-card-1));
        color: var(--color-main);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-main) 45%, transparent);
    }
    .reaction-chip:disabled { cursor: default; }
    .reaction-chip .emoji-face { width: 17px; height: 17px; font-size: 15px; line-height: 17px; }
    @media (min-width: 992px) {
        .emoji-like.me { justify-content: flex-end; }
    }

    .link-view-bilibili {
        flex-direction: column;
        cursor: pointer;
        width: 100%;
    }
    .link-view-bilibili > div.user {
        display: flex;
        align-items: center;
        margin-bottom: 10px;
    }
    .link-view-bilibili > div.user > img {
        width: 20px;
        border-radius: 100%;
        border: 2px solid transparent;
        outline: 2px solid var(--color-card);
    }
    .link-view-bilibili > div.user > span {
        flex: 1;
        margin-left: 10px;
        margin-right: 40px;
    }
    .link-view-bilibili > div.user > a {
        color: var(--color-font-2);
        font-size: 0.8rem;
    }
    .link-view-bilibili > img {
        margin-bottom: 10px;
        max-width: 100% !important;
        max-height: 30vh !important;
        width: fit-content;
        object-fit: contain;
    }
    .link-view-bilibili > a {
        color: var(--color-font-2) !important;
        font-size: 0.8rem;
        max-height: 4rem;
        overflow-y: scroll;
    }
    .link-view-bilibili > a::-webkit-scrollbar {
        background: transparent;
    }
    .link-view-bilibili > div.data {
        display: flex;
        flex-direction: row;
        align-items: center;
        font-size: 0.8rem;
        margin-top: 10px;
        justify-content: space-around;
        opacity: 0.7;
    }

    .link-view-music163 {
        width: calc(100% + 60px);
        margin-right: -60px;
        display: flex;
    }
    .link-view-music163 div {
        display: flex;
        flex-direction: column;
        flex: 1;
    }
    .link-view-music163 img {
        width: 60px;
        height: 60px;
        border-radius: 7px;
        margin-left: 20px;
    }
    .link-view-music163 a {
        text-wrap: nowrap;
        font-weight: bold;
        margin: 0;
    }
    .link-view-music163 span {
        text-wrap: nowrap;
        font-size: 0.8rem;
        opacity: 0.7;
    }
    .link-view-music163 svg {
        --size: 20px;
        color: #545454;
        width: var(--size);
        height: var(--size);
        padding: calc(calc(60px - var(--size)) / 2);
        transform: translateX(-100%);
    }
    .link-view-music163 svg.light {
        color: #e5e5e5;
    }
</style>
