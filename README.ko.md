# dsh-session-delete

[English](README.md) | 한국어

DeepSeek Harness(DSH) 웹 UI에 **세션 영구 삭제**를 추가하는 플러그인입니다.
DSH 0.4.x(0.4.0-rc.1 이상)용이며 0.4.0-rc.1에서 테스트했습니다.

DeepSeek과 무관한 비공식 커뮤니티 플러그인입니다.

## 설치

```sh
dsh plugin --profile web add github:psvm203/dsh-session-delete
```

설치 후 `dsh web`을 다시 시작하세요. 제거는 `dsh plugin --profile web remove dsh-session-delete`입니다.

## 사용

사이드바의 세션을 우클릭(또는 `…`)하거나 열린 대화 오른쪽 위의 `…`를 누르고 **세션 삭제…** 를 고릅니다.
브라우저 언어가 한국어면 한국어로, 아니면 DSH 언어 설정에 따라 영어/중국어로 표시됩니다.

## 삭제되는 것

- 세션 기록, 그 세션의 하위 에이전트 세션과 곁가지(side) 대화
- 워크스페이스 목록, 보관, 고정 정보
- 투영 캐시와 검색 인덱스 항목

실행 중인 작업은 먼저 중지됩니다. **되돌릴 수 없습니다.**

## 남는 것

- 프로젝트 파일, 이 세션에서 포크한 세션
- 첨부 파일(다른 세션과 공유될 수 있음), 임시 폴더로 넘친 도구 출력
- 이미 외부로 전송된 기록

디스크에서 복구 불가능하게 덮어쓰는 보안 삭제는 아닙니다.

## 제한

- JSONL 저장소(기본값)만 지원합니다. SQLite 세션 저장소는 DSH가 삭제를 지원하지 않아 거부됩니다.
- 다른 DSH 프로세스가 사용 중인 세션은 거부됩니다.
- 하위 에이전트 세션만 따로 삭제할 수는 없습니다.

## 동작 방식

삭제는 DSH의 `workspaceRegistry.deleteSession()`이 수행합니다. 0.4.0-rc.1에서 아직 비어 있는 두 부분만 플러그인이 채웁니다.

1. 열려 있는 세션의 Agent 해제. 공개 API가 없어 Cordis 내부 필드 `fiber._disposables`에서 agent-loop의 teardown을 찾아 실행합니다. DSH 구조가 바뀌면 아무것도 지우지 않고 "사용 중" 오류로 거부됩니다.
2. 투영 캐시와 검색 인덱스 정리.

HTTP 경로 `POST /dsh-session-delete/delete`는 로그인된 소유자만 호출할 수 있습니다.

테스트: `npm test`

## 라이선스

[MIT](LICENSE)
