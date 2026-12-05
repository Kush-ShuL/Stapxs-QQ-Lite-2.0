import { ChatInfoElem, MergeStackData } from '@renderer/function/elements/information'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useAuthStore } from './auth'

export const useChatStore = defineStore('chat', () => {
    const chatInfo = ref<ChatInfoElem>({
        show: { type: '', id: 0, name: '', avatar: '' },
        info: {
            group_info: {},
            user_info: {},
            me_info: {},
            group_members: [],
            group_files: {},
            group_sub_files: {},
            jin_info: {
                list: [],
                pages: 0,
            },
        },
    })

    const messageList = ref<any[]>([])
    const ownGroupCard = computed(() => {
        const { info, show } = chatInfo.value
        if (show.type !== 'group') return undefined
        const selfId = useAuthStore().loginInfo.uin
        return info.me_info.card ?? info.group_members.find(member => String(member.user_id) === String(selfId))?.card
    })
    const mergeMsgStack = ref<MergeStackData[]>([])
    const mergeMessageList = ref<any[] | undefined>(undefined)
    const mergeMessageImgList = ref<any[] | undefined>(undefined)

    return {
        chatInfo,
        ownGroupCard,
        messageList,
        mergeMsgStack,
        mergeMessageList,
        mergeMessageImgList,
    }
})
