import { backend } from '@renderer/runtime/backend'

const messageLimit = 80
const chatLimit = 40
const memory = new Map<string, any[]>()
let database: Promise<IDBDatabase | undefined> | undefined

function openCache() {
    // Tauri keeps persistent history in its encrypted database.
    if (backend.type === 'tauri' || typeof indexedDB === 'undefined') return
    database ??= new Promise(resolve => {
        const request = indexedDB.open('stapxs-recent-messages', 1)
        request.onupgradeneeded = () => {
            request.result.createObjectStore('chats', { keyPath: 'key' }).createIndex('updated', 'updated')
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(undefined)
    })
    return database
}

export function recentChatKey(account: string | number, type: string, id: string | number) {
    return JSON.stringify([String(account), type, String(id)])
}

export function mergeRecentMessages(older: any[], newer: any[]) {
    const messages = new Map<string, any>()
    for (const msg of [...older, ...newer]) {
        if (msg.message_id == null) continue
        const key = String(msg.message_id)
        const existing = messages.get(key)
        if (existing?.notice_type?.includes('recall')) continue
        messages.set(key, existing?.emoji_like && !msg.emoji_like && msg.post_type !== 'notice' ? { ...msg, emoji_like: existing.emoji_like } : msg)
    }
    return Array.from(messages.values()).sort((a, b) => a.time - b.time)
}

function remember(key: string, list: any[]) {
    memory.delete(key)
    memory.set(key, list)
    if (memory.size > chatLimit) memory.delete(memory.keys().next().value!)
}

export async function readRecentMessages(key: string): Promise<any[]> {
    const db = await openCache()
    if (!db) return [...(memory.get(key) ?? [])]
    return new Promise(resolve => {
        const request = db.transaction('chats').objectStore('chats').get(key)
        request.onsuccess = () => resolve(mergeRecentMessages(request.result?.messages ?? [], memory.get(key) ?? []))
        request.onerror = () => resolve([...(memory.get(key) ?? [])])
    })
}

export async function cacheRecentMessages(key: string, list: any[]) {
    if (!list.length) return
    const recent = mergeRecentMessages(memory.get(key) ?? [], list.filter(msg => !msg.fake_msg)).slice(-messageLimit)
    remember(key, recent)
    const db = await openCache()
    if (!db) return
    const store = db.transaction('chats', 'readwrite').objectStore('chats')
    const request = store.get(key)
    request.onsuccess = () => {
        const messages = mergeRecentMessages(request.result?.messages ?? [], recent).slice(-messageLimit)
        // Vue proxies cannot be structured-cloned. Keep transient editor and preview data out of storage.
        const snapshot = JSON.parse(JSON.stringify(messages, (name, value) =>
            name === 'originMsg' || name === 'fileView' ? undefined : value))
        store.put({ key, updated: Date.now(), messages: snapshot })
        const count = store.count()
        count.onsuccess = () => {
            let excess = count.result - chatLimit
            if (excess <= 0) return
            const oldest = store.index('updated').openKeyCursor()
            oldest.onsuccess = () => {
                const cursor = oldest.result
                if (!cursor || excess-- <= 0) return
                store.delete(cursor.primaryKey)
                cursor.continue()
            }
        }
    }
}
