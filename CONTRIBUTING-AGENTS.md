# Hướng dẫn cho các agent phát triển tính năng

## 1. Quy tắc sở hữu thư mục

**KHÔNG sửa các file dùng chung:** `src/types/**`, `src/data/**`, `src/lib/**`, `src/auth/**`, `src/services/**`,
`src/components/ui/**`, `src/components/shared/**`, `src/layout/**`, `src/App.tsx`, `src/main.tsx`, `src/index.css`,
`tailwind.config.js`, `package.json`.

Nếu cần helper/component mới → đặt trong thư mục tính năng của bạn (ví dụ `src/pages/board/lib/…`, `src/pages/board/components/…`).
Nếu một trường dữ liệu bị thiếu, hãy dùng trường `note` hoặc báo lại cho người điều phối — không tự sửa `types`.

| Route | File (bạn thay thế file này) | Collection chính |
|---|---|---|
| `/` | `src/pages/dashboard/DashboardPage.tsx` | (đọc tất cả) |
| `/my` | `src/pages/my/MySchedulePage.tsx` | assignments, tasks, shiftSwapRequests |
| `/matches` | `src/pages/matches/MatchesPage.tsx` | matches |
| `/matches/import` | `src/pages/matches/ImportPage.tsx` | importBatches, importMappings |
| `/board` | `src/pages/board/BoardPage.tsx` | assignments, schedulePublications, shiftSwapRequests |
| `/busy` | `src/pages/busy/BusyPage.tsx` | busySlots, availabilityConfirmations |
| `/tasks` | `src/pages/tasks/TasksPage.tsx` | tasks |
| `/publishing` | `src/pages/publishing/PublishingPage.tsx` | publishingRecords |
| `/competitions` | `src/pages/competitions/CompetitionsPage.tsx` | competitions, seasons, stages |
| `/competitions/:id` | `src/pages/competitions/CompetitionDetailPage.tsx` | competitionLinks, taskTemplates |
| `/reports` | `src/pages/reports/ReportsPage.tsx` | (đọc) |
| `/notifications` | `src/pages/notifications/NotificationsPage.tsx` | notifications |
| `/activity` | `src/pages/notifications/ActivityPage.tsx` | activityLogs |
| `/admin/catalog` | `src/pages/admin/CatalogPage.tsx` | sports, broadcastChannels, socialPlatforms, taskTypes, assignmentRoles, participants |
| `/admin/staff` | `src/pages/admin/StaffPage.tsx` | staff |
| `/settings` | `src/pages/settings/SettingsPage.tsx` | appSettings |

Mỗi trang **default export** component. Route đã khai báo (React.lazy) trong `App.tsx`; `/matches/import`, `/reports`,
`/admin/*` đã được bọc `RequireRole`. Query string (`?q=`, `?id=`, bộ lọc) do trang tự đọc bằng `useSearchParams`.
Topbar search điều hướng tới `/matches?q=<text>`.

## 2. Dữ liệu — `import { db, useCollection, useEntity, useLookup, useSettings } from '@/data'`

Tất cả collection nằm trong bộ nhớ (zustand), load lúc khởi động; mọi thao tác **đồng bộ** (trả kết quả ngay), lưu nền.
UI không bao giờ gọi Supabase/localStorage trực tiếp.

```ts
db.list(c): EntityMap[C][]                                   // snapshot, không reactive
db.get(c, id): EntityMap[C] | undefined
db.insert(c, row: NewEntity<C>, opts?): EntityMap[C]          // tự điền id (uuid), createdAt, updatedAt
db.insertMany(c, rows: NewEntity<C>[], opts?): EntityMap[C][]
db.update(c, id, patch: Patch<C>, opts?): EntityMap[C] | undefined   // shallow merge, tự cập nhật updatedAt
db.updateMany(c, ids, patch | (row) => patch, opts?)
db.remove(c, id, opts?) ; db.removeMany(c, ids, opts?)
db.log(entity, entityId, action, { before?, after?, note? })  // ghi ActivityLog tuỳ ý
db.settings(): AppSettings ; db.updateSettings(patch): AppSettings
db.actorId(): string | null                                    // staff id người dùng hiện tại
// opts: { log?: boolean (mặc định true), action?: string, note?: string }
```
Mỗi insert/update/remove tự ghi `activityLogs` (actor = người dùng hiện tại), trừ collection `activityLogs`/`notifications`.
Dùng `opts.action` (vd `'override'`, `'publish'`, `'import'`) và `opts.note` (vd lý do ghi đè).

Hooks (reactive): `useCollection(c)` → mảng, `useEntity(c, id)` → bản ghi | undefined, `useLookup(c)` → `Map<id, row>`,
`useSettings()` → AppSettings (đã merge mặc định), `useDbReady()`.

Khác: `resetAllData()` (Cài đặt → khôi phục demo), `isSupabaseMode`, `UNL_SAMPLE_CSV` (CSV Phụ lục B, dùng để test import), `parseUnlSample()`.

Tên collection (`CollectionName`): sports, broadcastChannels, socialPlatforms, taskTypes, assignmentRoles, participants, competitions,
seasons, stages, competitionLinks, taskTemplates, staff, matches, busySlots, availabilityConfirmations, assignments, shiftSwapRequests,
schedulePublications, tasks, publishingRecords, importBatches, importMappings, notifications, activityLogs, appSettings.

Lưu ý mô hình:
- `Match.channelIds` / `platformIds` lưu trực tiếp trên trận. `endAt` không lưu — dùng `matchEnd(match)`.
- "Không xóa cứng danh mục đã dùng" → đặt `isActive: false`.
- Nhãn tiếng Việt cho enum: `MATCH_STATUS_LABEL`, `TASK_STATUS_LABEL`, `PUBLISHING_STATUS_LABEL`, `ASSIGNMENT_STATUS_LABEL`,
  `BUSY_KIND_LABEL`, `SWAP_STATUS_LABEL`, `SYSTEM_ROLE_LABEL`, `STAFF_STATUS_LABEL`, `EVENT_KIND_LABEL`, `LICENSE_STATUS_LABEL`,
  `STAGE_KIND_LABEL`, `LINK_KIND_LABEL`, `MATCH_PRIORITY_LABEL`, `TASK_PRIORITY_LABEL`, `CONFLICT_LEVEL_LABEL` (từ `@/types`).
- Phân công "đang hiệu lực" = status khác `cancelled`/`reassigned` (`isActiveAssignment`). Bản nháp = `draft`, công bố = `published`.

## 3. Thông báo — `import { notify, managerIds } from '@/services/notify'`
```ts
notify(recipientIds: string | (string|null|undefined)[], { type: NotificationType, title, body?, link? }): Notification[]
managerIds(): string[]   // admin + manager đang làm
```

## 4. Auth — `import { useAuth, RequireRole } from '@/auth'`
`useAuth()` → `{ mode, currentStaff, role, can(action), isManager, isAdmin, logout, ... }`.
Actions: manageCatalog, manageStaff (admin) · manageCompetition, editMatch, assign, override, import, editAnyBusy (admin, manager) ·
editOwnBusy, editTask (admin, manager, producer) · viewReports (tất cả).
Producer chỉ được sửa dữ liệu của chính mình (busy slot, task/publishing được giao) — trang tự kiểm tra `staffId === currentStaff.id`.
`<RequireRole roles={['admin']} action="assign" fallback={null}>…</RequireRole>`.

## 5. Thời gian — `@/lib/time` (luôn dùng, không dùng `new Date().getHours()` trực tiếp)
`TZ`, `nowISO()`, `toZoned(d)`, `fromLocalInput('yyyy-MM-dd','HH:mm') → ISO`, `formatVN(d, pattern='dd/MM/yyyy HH:mm')`,
`localDateStr(d)`, `localTimeStr(d)`, `matchEnd(m) → ISO`, `matchInterval(m) → {start,end}` (có buffer), `matchHours(m)`,
`isNightMatch(d)`, `nightLabel(d)` ("Đêm T5 → rạng sáng T6" | null), `weekdayVN(d)` (T2..CN), `weekdayLongVN(d)`,
`weekStart(d)` → 'yyyy-MM-dd' thứ Hai, `addDaysStr`, `addWeeksStr`, `weekDays(ws)`, `weekRange(ws)`, `dayRange(date)`,
`overlaps(aS,aE,bS,bE)`, `isWithin(d,s,e)`, `weekLabel(ws)`.

## 6. Xung đột — `@/lib/conflicts` (thuần, có test)
```ts
checkAssignment({ match, staff, allMatches, assignments, busySlots, confirmations, settings, excludeAssignmentId?, allStaff? })
  → { level: 'ok'|'warn'|'error'|'blocked', issues: { code, level, message, refId? }[] }
staffWorkload(staffId, weekStartOrIso, allMatches, assignments, excludeAssignmentId?) → { matches, hours, nightMatches, highPriority }
evaluateOverride(result, reason, canOverride=true) → { allowed, requiresOverride, message? }
conflictFields(result, override?: { reason, by }) → { hasConflict, conflictDetails, overrideReason, overriddenBy }  // spread vào Assignment
suggestAssignments({ targets, staff, allMatches, assignments, busySlots, confirmations, settings, allowWarn? }) → { matchId, staffId, level, issues, reason }[]
isActiveAssignment(a), isActiveMatch(m), maxLevel(levels), levelRank(level)
```
Mã: BUSY_OVERLAP, PARALLEL_OK, PARALLEL_EXCEEDED, DUPLICATE_IN_MATCH, UNCONFIRMED_WEEK, OVER_MAX_MATCHES, HIGH_WORKLOAD, SHORT_REST, STAFF_INACTIVE.
Truyền `allStaff` để rule E tính trung bình team chính xác.

## 7. UI kit — `import { … } from '@/components/ui'`
- `Button` {variant: primary|secondary|outline|ghost|danger, size: xs|sm|md|lg|icon, loading, icon}
- `Input`, `Select` {options: {value,label}[], placeholder}, `Textarea` — đều nhận {label, hint, error, wrapperClassName}; `Field`; `Checkbox` {label, description}; `Switch` {checked, onChange, label}
- `Badge` {variant: default|primary|success|warning|danger|info|outline, color?: hex, solid?, size, dot}
- `Card`, `CardHeader` {title, description, actions}, `CardBody`, `CardFooter`, `StatCard` {label, value, hint, icon, tone, onClick}
- `Modal`/`Dialog` {open, onClose, title, description, footer, size: sm|md|lg|xl|full}; `Drawer` {open, onClose, title, footer, side, widthClass}
- `ConfirmDialog` (controlled) và `useConfirm()` → `await confirm({ title, message, danger, confirmText, input?: {label, required} })` trả `true|false` hoặc chuỗi nhập
- `useToast()` → `toast.success/error/warning/info(title, description?)`
- `Tabs` {items: {value,label,icon?,count?}[], value, onChange, variant: underline|pills}
- `Table`, `THead`, `TBody`, `TR` {selected}, `TH`, `TD`
- `EmptyState` {icon, title, description, action}, `Tooltip` {content, side}, `Spinner`, `PageSpinner`, `Skeleton`
- `PageHeader` {title, description, actions, children}, `Menu` {trigger, items: ({label, icon, onClick, danger} | 'divider')[]}
- `cn()` từ `@/lib/cn`; `exportCSV(rows, file, columns?)`, `exportXLSX(rows | {sheet: rows}, file)`, `downloadText(text, file, mime)` từ `@/lib/csv`

Shared (`@/components/shared`): `CompetitionBadge` {competition | competitionId, full, solid}, `StaffAvatar` {staff | staffId, size, showName},
`StatusBadge` {kind: match|assignment|task|publishing|swap|priority, status}, `ConflictBadge` {level, issues, label, compact},
`DateRangeNav` {value: weekStart, onChange}, `FilterBar` {children, actions}, `SearchInput` {value, onChange, placeholder}, `normalizeVN(s)`.

Màu theme (Tailwind): `primary` (`hover`, `soft`, `fg`), `bg`, `bg-muted`, `surface`, `border`, `fg`, `fg-muted`, `success`, `warning`, `danger` (+ `-soft`).
Dùng `bg-surface` cho thẻ, `text-fg-muted` cho chữ phụ để dark mode hoạt động. Màu giải chỉ dùng cho badge/viền trái thẻ trận.

## 8. Kiểm tra trước khi xong
`npx tsc --noEmit`, `npx vitest run`, `npm run build` phải xanh. Test của bạn đặt cạnh code (`*.test.ts`).
