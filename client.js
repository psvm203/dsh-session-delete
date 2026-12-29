/**
 * Browser half: a "Delete session" action in the session menus and its
 * confirmation dialog. Hand-written in the harness's module format; no build step.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-delete-menu',
  factory(require) {
    const { createElement: h, Fragment, useState, useSyncExternalStore } = require('react')
    const { Button, IconTrashOutlineRegular, Modal } = require('@deepseek-ai/dsh-client-ui-primitives/client')

    const NS = 'sessionDeleteMenu'
    // Relative, so it also works behind a path-prefix proxy.
    const ROUTE = 'session-delete-menu/delete'
    const ICON = 'session-delete-menu.delete'

    const en = {
      'menu': 'Delete session…',
      'title': 'Delete this session?',
      'desc': '“{title}” will be permanently deleted. This cannot be undone.',
      'scope': 'Its subagent and side conversations are deleted too, and any running work is stopped. Files in your project are not touched.',
      'untitled': 'Untitled session',
      'cancel': 'Cancel',
      'close': 'Close',
      'confirm': 'Delete permanently',
      'pending': 'Deleting…',
      'done': 'Session deleted',
      'error.not-found': 'This session no longer exists.',
      'error.subagent': 'A subagent session can only be deleted together with the session that created it.',
      'error.unsupported': 'The configured session storage does not support deletion.',
      'error.busy': 'Running work did not stop in time. Try again in a moment.',
      'error.in-use': 'Another DeepSeek Harness process is using this session. Close it there and try again.',
      'error.incomplete': 'Some of the session’s data could not be removed. Try again.',
      'error.forbidden': 'Only the owner of this harness can delete sessions.',
      'error.failed': 'The session could not be deleted. See the harness log for details.',
      'error.network': 'No response from the harness. The session may or may not have been deleted.',
    }
    const ko = {
      'menu': '세션 삭제…',
      'title': '이 세션을 삭제할까요?',
      'desc': '“{title}” 세션이 영구 삭제되며 되돌릴 수 없습니다.',
      'scope': '하위 에이전트 세션과 곁가지 대화도 함께 삭제되고, 실행 중인 작업은 중지됩니다. 프로젝트 파일은 건드리지 않습니다.',
      'untitled': '제목 없는 세션',
      'cancel': '취소',
      'close': '닫기',
      'confirm': '영구 삭제',
      'pending': '삭제 중…',
      'done': '세션을 삭제했습니다',
      'error.not-found': '이미 존재하지 않는 세션입니다.',
      'error.subagent': '하위 에이전트 세션은 이를 만든 세션과 함께만 삭제할 수 있습니다.',
      'error.unsupported': '현재 세션 저장소는 삭제를 지원하지 않습니다.',
      'error.busy': '실행 중인 작업이 제때 멈추지 않았습니다. 잠시 후 다시 시도하세요.',
      'error.in-use': '다른 DeepSeek Harness 프로세스가 이 세션을 사용 중입니다. 그쪽에서 닫은 뒤 다시 시도하세요.',
      'error.incomplete': '세션 데이터 일부를 지우지 못했습니다. 다시 시도하세요.',
      'error.forbidden': '이 하네스의 소유자만 세션을 삭제할 수 있습니다.',
      'error.failed': '세션을 삭제하지 못했습니다. 자세한 내용은 하네스 로그를 확인하세요.',
      'error.network': '하네스가 응답하지 않습니다. 세션이 삭제되었는지 확인할 수 없습니다.',
    }
    const zh = {
      'menu': '删除会话…',
      'title': '删除这个会话？',
      'desc': '“{title}”将被永久删除，且无法撤销。',
      'scope': '它的子代理会话和旁支对话也会一并删除，正在运行的任务会被停止。项目文件不受影响。',
      'untitled': '未命名会话',
      'cancel': '取消',
      'close': '关闭',
      'confirm': '永久删除',
      'pending': '正在删除…',
      'done': '会话已删除',
      'error.not-found': '该会话已不存在。',
      'error.subagent': '子代理会话只能随创建它的会话一起删除。',
      'error.unsupported': '当前会话存储不支持删除。',
      'error.busy': '正在运行的任务未能及时停止，请稍后重试。',
      'error.in-use': '另一个 DeepSeek Harness 进程正在使用该会话，请先在那里关闭后重试。',
      'error.incomplete': '部分会话数据未能删除，请重试。',
      'error.forbidden': '只有此 Harness 的所有者可以删除会话。',
      'error.failed': '无法删除会话，详情请查看 Harness 日志。',
      'error.network': 'Harness 没有响应，无法确认会话是否已删除。',
    }

    /** @returns the deleted session ids, or the `error.*` code of a failure. */
    async function requestDelete(sessionId) {
      let response
      try {
        response = await fetch(new URL(ROUTE, document.baseURI), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId }),
        })
      } catch {
        return { failure: 'network' }
      }
      const { code, deleted } = await response.json().catch(() => ({}))
      // A session that is already gone is what was asked for.
      if (response.ok || code === 'not-found') return { deleted: deleted ?? [sessionId] }
      return { failure: `error.${code}` in en ? code : 'failed' }
    }

    return {
      inject: ['contextMenus', 'locale', 'sessions', 'slots', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'session-delete-menu: dictionaries')
        const translate = ctx.locale.bind(NS)
        // The harness ships no Korean UI, so its locale never reads "ko"; follow the browser instead.
        const korean = /^ko\b/i.test(navigator.language)
        const t = (key, params = {}) => korean
          ? ko[key].replace(/\{(\w+)\}/g, (_, param) => params[param])
          : translate(key, params)

        // The session awaiting confirmation: { sessionId, title } or null.
        let request = null
        const listeners = new Set()
        const setRequest = (next) => {
          request = next
          for (const listener of listeners) listener()
        }
        const subscribe = (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        }

        function Dialog({ sessionId, title }) {
          const [pending, setPending] = useState(false)
          const [error, setError] = useState(undefined)
          const close = () => { if (!pending) setRequest(null) }
          const confirm = async () => {
            setPending(true)
            setError(undefined)
            const { failure, deleted } = await requestDelete(sessionId)
            setPending(false)
            if (failure !== undefined) {
              // A refused deletion may already have released the session, which hides its row.
              void ctx.sessions.refresh()
              return setError(failure)
            }
            // Read before the rows go: whether this window shows a deleted conversation.
            const showing = deleted.some(id => ctx.sessions.retainInfo(id).getSnapshot().retainedBy.mainView > 0)
            // Drop the rows even if the harness's removal event was missed.
            for (const id of deleted) ctx.sessions.handleSessionRemoved(id)
            if (showing) ctx.uiWorkspace.startSession()
            setRequest(null)
            ctx.contextMenus.notify(t('done'), true)
          }
          return h(Modal, {
            open: true,
            onClose: close,
            closeLabel: t('close'),
            title: t('title'),
            tone: 'warning',
            description: t('desc', { title: title || t('untitled') }),
            footer: h(Fragment, null,
              h(Button, { 'variant': 'outline', 'disabled': pending, 'onClick': close, 'data-modal-autofocus': true }, t('cancel')),
              h(Button, {
                variant: 'outline',
                disabled: pending,
                onClick: confirm,
                style: { color: 'var(--dsw-alias-state-error-primary)' },
              }, t(pending ? 'pending' : 'confirm'))),
          },
          h('p', { style: { margin: 0 } }, t('scope')),
          error !== undefined && h('p', {
            role: 'alert',
            style: { margin: '12px 0 0', color: 'var(--dsw-alias-state-error-primary)' },
          }, t(`error.${error}`)))
        }

        function DialogHost() {
          const current = useSyncExternalStore(subscribe, () => request)
          return current === null ? null : h(Dialog, { key: current.sessionId, ...current })
        }

        ctx.slots.inject('contextMenu.icon', () =>
          ctx.slots.register({ name: 'contextMenu.icon', key: ICON }, IconTrashOutlineRegular))
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'session-delete-menu', order: 50 }, DialogHost))

        // Not `displayTitle`: for an untitled session that is its project's name.
        const titleOf = sessionId => ctx.sessions.list.getSnapshot().byId?.[sessionId]?.title
        // "session" is the sidebar row; "sessionHeader" is the open conversation's own menu.
        for (const target of ['session', 'sessionHeader']) {
          ctx.effect(() => ctx.contextMenus.register({
            id: 'session-delete-menu.delete',
            target,
            order: 900,
            observe: () => [ctx.locale],
            resolve: ({ sessionId, displayTitle }) => [{
              id: 'delete',
              label: t('menu'),
              icon: { key: ICON },
              danger: true,
              separatorBefore: true,
              afterContent: true,
              run: () => setRequest({ sessionId, title: displayTitle || titleOf(sessionId) }),
            }],
          }), `session-delete-menu: ${target} menu`)
        }
      },
    }
  },
})
