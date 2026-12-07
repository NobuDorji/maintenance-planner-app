"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { createPortal } from "react-dom";
import { AiPlannerPanel } from "@/components/AiPlannerPanel";
import { AppBrandHeader } from "@/components/AppBrandHeader";
import { DEFAULT_TIME_SLOT, TIME_SLOTS, type TimeSlot } from "@/lib/timeSlots";
import { dateKey } from "@/lib/operatingDays";

type Equipment = {
  id: number;
  name: string;
  location: string;
  taskType: string;
  cycleLabel: string;
  cycleDays: number;
  scheduleType: "interval_days" | "times_per_week";
  timesPerWeek: number | null;
  lastDoneAt: string;
};

type UnscheduledEquipment = {
  equipment: Equipment;
  requestIndex: number;
  requestTotal: number;
};

type TeamMember = {
  id: number;
  name: string;
};

type ScheduledTask = {
  id: number;
  equipmentId: number;
  day: string;
  slot: string;
  createdAt: string;
  status: "planned" | "done";
  doneAt: string | null;
  doneByMemberId: number | null;
  doneByMemberNames: string;
  doneByMember: TeamMember | null;
  note: string;
};

const DAYS = ["月", "火", "水", "木", "金", "土"] as const;
type DayLabel = (typeof DAYS)[number];
const DAY_MS = 24 * 60 * 60 * 1000;

const JS_WEEKDAY_TO_DAY: Record<number, DayLabel | null> = {
  0: null,
  1: "月",
  2: "火",
  3: "水",
  4: "木",
  5: "金",
  6: "土",
};

const getDayLabelForDate = (date: Date): DayLabel | null =>
  JS_WEEKDAY_TO_DAY[date.getDay()] ?? null;

const getDateForWeekDay = (weekStart: Date, day: DayLabel) => {
  const idx = DAYS.indexOf(day);
  return new Date(weekStart.getTime() + idx * DAY_MS);
};

const formatSelectedDayLabel = (weekStart: Date, day: DayLabel) =>
  getDateForWeekDay(weekStart, day).toLocaleDateString("ja-JP", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
  });

/** 作業名ごとに左アクセント色を固定（長いリストの区切り用） */
const TASK_TYPE_BORDER_ACCENTS = [
  "border-l-blue-500",
  "border-l-violet-500",
  "border-l-teal-500",
  "border-l-orange-500",
  "border-l-rose-500",
  "border-l-indigo-500",
] as const;

const taskTypeAccentBorder = (taskType: string) => {
  let hash = 0;
  for (let i = 0; i < taskType.length; i += 1) {
    hash = (hash + taskType.charCodeAt(i)) % TASK_TYPE_BORDER_ACCENTS.length;
  }
  return TASK_TYPE_BORDER_ACCENTS[hash];
};

/** 縦スクロールのリストでカード境界をはっきりさせる */
const listCardStripeBg = (index: number) =>
  index % 2 === 0 ? "bg-white" : "bg-slate-50";

const getSlotAnchorId = (day: string, slot: string, mode: "day" | "week") =>
  `slot-anchor-${mode}-${day}-${slot.replace(/[^a-zA-Z0-9]/g, "-")}`;

const getWeekStart = (date: Date) => {
  const base = new Date(date);
  base.setHours(0, 0, 0, 0);
  const day = base.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  base.setDate(base.getDate() + diff);
  return base;
};

const formatWeekLabel = (weekStart: Date) => {
  const end = new Date(weekStart.getTime() + DAY_MS * 6);
  return `${weekStart.toLocaleDateString("ja-JP")} - ${end.toLocaleDateString("ja-JP")}`;
};

/** 実行日時：年・秒なし（例: 5/2(土) 14:30） */
const formatDoneAtDisplay = (iso: string) => {
  const d = new Date(iso);
  const datePart = d.toLocaleDateString("ja-JP", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
  });
  const timePart = d.toLocaleTimeString("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${datePart} ${timePart}`;
};

/** 実行済みの「実施者」文字列から班員 ID を推測（ダブルクリック編集用） */
const memberIdsFromDoneNames = (names: string, members: TeamMember[]) => {
  const parts = names
    .split(/[、,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  return members.filter((m) => parts.includes(m.name)).map((m) => m.id);
};

/** カレンダー上の「今週」基準から何週離れているか（表示用） */
const getRelativeWeekPhrase = (weekStart: Date) => {
  const thisWeekMs = getWeekStart(new Date()).getTime();
  const selectedMs = getWeekStart(weekStart).getTime();
  const diff = Math.round((selectedMs - thisWeekMs) / (7 * DAY_MS));
  if (diff === 0) return "今週";
  if (diff === -1) return "先週";
  if (diff === 1) return "来週";
  if (diff < -1) return `${-diff}週前`;
  return `${diff}週後`;
};

/** 週ナビボタンをラベルと同系色にする（ラベルが emerald のときだけ緑枠） */
const weekNavButtonClass = (active: boolean, emeraldAccent: boolean) => {
  const base =
    "rounded px-3 py-1 text-sm ring-1 disabled:cursor-not-allowed disabled:opacity-50";
  if (!active) {
    return `${base} bg-white text-slate-700 ring-slate-300 hover:bg-slate-50`;
  }
  if (emeraldAccent) {
    return `${base} bg-emerald-100 font-semibold text-emerald-800 ring-emerald-400 hover:bg-emerald-100`;
  }
  return `${base} bg-slate-200 font-semibold text-slate-700 ring-slate-400 hover:bg-slate-200`;
};

export default function Page() {
  const [equipmentList, setEquipmentList] = useState<Equipment[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [scheduledTasks, setScheduledTasks] = useState<ScheduledTask[]>([]);
  const [activeDragEquipmentId, setActiveDragEquipmentId] = useState<number | null>(
    null,
  );
  const [detailTaskId, setDetailTaskId] = useState<number | null>(null);
  const [selectedOperatorIds, setSelectedOperatorIds] = useState<number[]>([]);
  const [noteInput, setNoteInput] = useState("");
  const [activeDragScheduleId, setActiveDragScheduleId] = useState<number | null>(null);
  const [pulseTaskId, setPulseTaskId] = useState<number | null>(null);
  const plannedTapTimerRef = useRef<number | null>(null);
  const slotDragActiveRef = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [weekRefreshing, setWeekRefreshing] = useState(false);
  const [weekStripHighlight, setWeekStripHighlight] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedWeekStart, setSelectedWeekStart] = useState<Date>(() =>
    getWeekStart(new Date()),
  );
  const [selectedTaskTypeTab, setSelectedTaskTypeTab] = useState<string>("ALL");
  const [advancePullInMode, setAdvancePullInMode] = useState(false);
  const [forwardEquipment, setForwardEquipment] = useState<Equipment[]>([]);
  const [forwardSchedules, setForwardSchedules] = useState<ScheduledTask[]>([]);
  const [forwardLoading, setForwardLoading] = useState(false);
  const [forwardError, setForwardError] = useState("");
  const [planTargetEquipmentId, setPlanTargetEquipmentId] = useState<number | null>(null);
  const [planDayInput, setPlanDayInput] = useState<(typeof DAYS)[number]>(DAYS[0]);
  const [planSlotInput, setPlanSlotInput] = useState<TimeSlot>(DEFAULT_TIME_SLOT);
  const [moveTargetTaskId, setMoveTargetTaskId] = useState<number | null>(null);
  const [moveDayInput, setMoveDayInput] = useState<(typeof DAYS)[number]>(DAYS[0]);
  const [moveSlotInput, setMoveSlotInput] = useState<TimeSlot>(DEFAULT_TIME_SLOT);
  const [timetableView, setTimetableView] = useState<"day" | "week">("day");
  const [selectedDay, setSelectedDay] = useState<DayLabel>(
    () => getDayLabelForDate(new Date()) ?? DAYS[0],
  );
  const [nonOperatingDateKeys, setNonOperatingDateKeys] = useState<Set<string>>(new Set());
  const [operatingOverrideDateKeys, setOperatingOverrideDateKeys] = useState<Set<string>>(
    new Set(),
  );
  const [requiredCountByEquipment, setRequiredCountByEquipment] = useState<Record<number, number>>(
    {},
  );
  const [bulkSettingOffDays, setBulkSettingOffDays] = useState(false);
  const [pendingScrollTarget, setPendingScrollTarget] = useState<{
    day: DayLabel;
    slot: TimeSlot;
  } | null>(null);
  const plannerInitialFetchDone = useRef(false);

  const forwardWeekStart = useMemo(
    () => getWeekStart(new Date(selectedWeekStart.getTime() + 7 * DAY_MS)),
    [selectedWeekStart],
  );

  const relativeWeekPhrase = useMemo(
    () => getRelativeWeekPhrase(selectedWeekStart),
    [selectedWeekStart],
  );

  const weekNavMatchesPrev = useMemo(
    () => relativeWeekPhrase === "先週" || relativeWeekPhrase.endsWith("週前"),
    [relativeWeekPhrase],
  );
  const weekNavMatchesNext = useMemo(
    () => relativeWeekPhrase === "来週" || relativeWeekPhrase.endsWith("週後"),
    [relativeWeekPhrase],
  );

  const equipmentById = useMemo(
    () =>
      equipmentList.reduce<Record<number, Equipment>>((acc, item) => {
        acc[item.id] = item;
        return acc;
      }, {}),
    [equipmentList],
  );

  const scheduledCountByEquipment = useMemo(
    () =>
      scheduledTasks.reduce<Record<number, number>>((acc, task) => {
        acc[task.equipmentId] = (acc[task.equipmentId] ?? 0) + 1;
        return acc;
      }, {}),
    [scheduledTasks],
  );

  const unscheduledEquipments = useMemo(() => {
    const rows: UnscheduledEquipment[] = [];
    for (const equipment of equipmentList) {
      const required = requiredCountByEquipment[equipment.id] ?? 0;
      const planned = scheduledCountByEquipment[equipment.id] ?? 0;
      const missing = Math.max(0, required - planned);
      for (let i = 0; i < missing; i += 1) {
        rows.push({ equipment, requestIndex: i + 1, requestTotal: missing });
      }
    }
    return rows;
  }, [equipmentList, requiredCountByEquipment, scheduledCountByEquipment]);

  const unscheduledEquipmentsForward = useMemo(() => {
    const scheduledForward = forwardSchedules.reduce<Record<number, number>>((acc, task) => {
      acc[task.equipmentId] = (acc[task.equipmentId] ?? 0) + 1;
      return acc;
    }, {});
    const rows: UnscheduledEquipment[] = [];
    for (const equipment of forwardEquipment) {
      const required =
        equipment.scheduleType === "times_per_week" ? Math.max(1, equipment.timesPerWeek ?? 1) : 1;
      const planned = scheduledForward[equipment.id] ?? 0;
      const missing = Math.max(0, required - planned);
      for (let i = 0; i < missing; i += 1) {
        rows.push({ equipment, requestIndex: i + 1, requestTotal: missing });
      }
    }
    return rows;
  }, [forwardEquipment, forwardSchedules]);

  const taskTypeTabs = useMemo(() => {
    const source = advancePullInMode ? unscheduledEquipmentsForward : unscheduledEquipments;
    return Array.from(new Set(source.map((row) => row.equipment.taskType)));
  }, [advancePullInMode, unscheduledEquipments, unscheduledEquipmentsForward]);

  const filteredUnscheduledEquipments = useMemo(() => {
    const source = advancePullInMode ? unscheduledEquipmentsForward : unscheduledEquipments;
    return selectedTaskTypeTab === "ALL"
      ? source
      : source.filter((row) => row.equipment.taskType === selectedTaskTypeTab);
  }, [
    advancePullInMode,
    unscheduledEquipments,
    unscheduledEquipmentsForward,
    selectedTaskTypeTab,
  ]);
  const doneCount = scheduledTasks.filter((task) => task.status === "done").length;
  const totalDueCount = Object.values(requiredCountByEquipment).reduce((acc, n) => acc + n, 0);
  const allPlanned = totalDueCount > 0 && unscheduledEquipments.length === 0;
  const allDone = totalDueCount > 0 && doneCount === totalDueCount;

  useEffect(() => {
    if (selectedTaskTypeTab !== "ALL" && !taskTypeTabs.includes(selectedTaskTypeTab)) {
      setSelectedTaskTypeTab("ALL");
    }
  }, [taskTypeTabs, selectedTaskTypeTab]);

  const fetchPlannerData = async (weekStart: Date) => {
    const response = await fetch(
      `/api/planner-data?weekStart=${encodeURIComponent(weekStart.toISOString())}`,
      { cache: "no-store" },
    );
    if (!response.ok) {
      throw new Error("初期データの取得に失敗しました。");
    }
    const data = (await response.json()) as {
      equipment: Equipment[];
      teamMembers: TeamMember[];
      schedules: ScheduledTask[];
      requiredCountByEquipment?: Record<number, number>;
      nonOperatingDates?: string[];
      operatingDates?: string[];
    };
    setEquipmentList(data.equipment);
    setTeamMembers(data.teamMembers);
    setScheduledTasks(data.schedules);
    setRequiredCountByEquipment(data.requiredCountByEquipment ?? {});
    setNonOperatingDateKeys(
      new Set((data.nonOperatingDates ?? []).map((iso) => dateKey(new Date(iso)))),
    );
    setOperatingOverrideDateKeys(
      new Set((data.operatingDates ?? []).map((iso) => dateKey(new Date(iso)))),
    );
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (plannerInitialFetchDone.current) {
        setWeekRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage("");
      try {
        await fetchPlannerData(selectedWeekStart);
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error ? error.message : "データ取得でエラーが発生しました。",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          setWeekRefreshing(false);
          plannerInitialFetchDone.current = true;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedWeekStart]);

  useEffect(() => {
    const refreshCurrentWeek = async () => {
      if (document.visibilityState !== "visible") return;
      setWeekRefreshing(true);
      try {
        await fetchPlannerData(selectedWeekStart);
      } catch {
        setErrorMessage("最新データの再取得に失敗しました。");
      } finally {
        setWeekRefreshing(false);
      }
    };
    const onVisibility = () => {
      void refreshCurrentWeek();
    };
    const onFocus = () => {
      void refreshCurrentWeek();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [selectedWeekStart]);

  useEffect(() => {
    if (!advancePullInMode) {
      setForwardEquipment([]);
      setForwardSchedules([]);
      setForwardLoading(false);
      setForwardError("");
      return;
    }

    let cancelled = false;
    setForwardLoading(true);
    setForwardError("");

    (async () => {
      try {
        const response = await fetch(
          `/api/planner-data?weekStart=${encodeURIComponent(forwardWeekStart.toISOString())}`,
          { cache: "no-store" },
        );
        if (!response.ok) throw new Error();
        const data = (await response.json()) as {
          equipment: Equipment[];
          schedules: ScheduledTask[];
        };
        if (!cancelled) {
          setForwardEquipment(data.equipment);
          setForwardSchedules(data.schedules);
        }
      } catch {
        if (!cancelled) {
          setForwardError("来週分のデータ取得に失敗しました。");
          setForwardEquipment([]);
          setForwardSchedules([]);
        }
      } finally {
        if (!cancelled) setForwardLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [advancePullInMode, forwardWeekStart]);

  useEffect(() => {
    setWeekStripHighlight(true);
    const id = window.setTimeout(() => setWeekStripHighlight(false), 850);
    return () => window.clearTimeout(id);
  }, [selectedWeekStart]);

  useEffect(() => {
    if (relativeWeekPhrase !== "今週") return;
    const todayDay = getDayLabelForDate(new Date());
    if (todayDay) setSelectedDay(todayDay);
  }, [selectedWeekStart, relativeWeekPhrase]);

  const todayDayLabel = useMemo(() => getDayLabelForDate(new Date()), []);
  const dayDateKey = useCallback(
    (day: DayLabel) => dateKey(getDateForWeekDay(selectedWeekStart, day)),
    [selectedWeekStart],
  );
  const isDayNonOperating = useCallback(
    (day: DayLabel) => {
      if (day === "土") return !operatingOverrideDateKeys.has(dayDateKey(day));
      return nonOperatingDateKeys.has(dayDateKey(day));
    },
    [dayDateKey, nonOperatingDateKeys, operatingOverrideDateKeys],
  );

  const toggleDayNonOperating = useCallback(
    async (day: DayLabel) => {
      setPendingScrollTarget(null);
      const key = dayDateKey(day);
      const active = !isDayNonOperating(day);
      const date = getDateForWeekDay(selectedWeekStart, day);
      const response = await fetch("/api/non-operating-days", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: date.toISOString(), active }),
      });
      if (!response.ok) {
        setErrorMessage("非稼働日の更新に失敗しました。");
        return;
      }
      setNonOperatingDateKeys((prev) => {
        const next = new Set(prev);
        if (active) next.add(key);
        else next.delete(key);
        return next;
      });
      if (day === "土") {
        setOperatingOverrideDateKeys((prev) => {
          const next = new Set(prev);
          if (active) next.delete(key);
          else next.add(key);
          return next;
        });
      }
      try {
        await fetchPlannerData(selectedWeekStart);
      } catch {
        setErrorMessage("非稼働日は保存しましたが、表示更新に失敗しました。");
      }
    },
    [dayDateKey, isDayNonOperating, selectedWeekStart],
  );

  const setWholeWeekNonOperating = useCallback(async () => {
    setBulkSettingOffDays(true);
    setPendingScrollTarget(null);
    const allOff = DAYS.every((day) => isDayNonOperating(day));
    try {
      await Promise.all(
        DAYS.map((day) =>
          fetch("/api/non-operating-days", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              date: getDateForWeekDay(selectedWeekStart, day).toISOString(),
              // 一括解除時は平日を稼働へ戻し、土曜はデフォルト非稼働を維持
              active: allOff ? day === "土" : true,
            }),
          }),
        ),
      );
      await fetchPlannerData(selectedWeekStart);
    } catch {
      setErrorMessage("この週を一括で非稼働にする処理に失敗しました。");
    } finally {
      setBulkSettingOffDays(false);
    }
  }, [isDayNonOperating, selectedWeekStart]);

  useEffect(() => {
    if (!pendingScrollTarget) return;
    const mode = timetableView === "day" ? "day" : "week";
    const anchorId = getSlotAnchorId(pendingScrollTarget.day, pendingScrollTarget.slot, mode);
    const anchor = document.getElementById(anchorId);
    if (!anchor) {
      setPendingScrollTarget(null);
      return;
    }
    window.requestAnimationFrame(() => {
      anchor.scrollIntoView({ behavior: "smooth", block: "center" });
      setPendingScrollTarget(null);
    });
  }, [pendingScrollTarget, scheduledTasks, selectedDay, timetableView]);

  const createSchedule = useCallback(async (equipmentId: number, day: string, slot: string) => {
    const response = await fetch("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        equipmentId,
        day,
        slot,
        weekStart: selectedWeekStart.toISOString(),
      }),
    });

    if (!response.ok) {
      const data = (await response.json()) as { error?: string };
      setErrorMessage(data.error ?? "計画の保存に失敗しました。");
      return;
    }

    const data = (await response.json()) as { schedule: ScheduledTask };
    setScheduledTasks((prev) => [...prev, data.schedule]);
    return true;
  }, [selectedWeekStart]);

  const handleDrop = async (day: string, slot: string) => {
    if (!activeDragEquipmentId) return;
    const ok = await createSchedule(activeDragEquipmentId, day, slot);
    if (!ok) return;
    setActiveDragEquipmentId(null);
  };

  const moveSchedule = useCallback(async (scheduleId: number, day: string, slot: string) => {
    const response = await fetch(`/api/schedules/${scheduleId}/slot`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day, slot }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setErrorMessage(data.error ?? "移動に失敗しました。");
      return false;
    }
    const data = (await response.json()) as { schedule: ScheduledTask };
    setScheduledTasks((prev) =>
      prev.map((task) => (task.id === scheduleId ? data.schedule : task)),
    );
    return true;
  }, []);

  const removeSchedule = useCallback(async (scheduleId: number) => {
    const response = await fetch(`/api/schedules/${scheduleId}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setErrorMessage("計画の削除に失敗しました。");
      return;
    }

    setScheduledTasks((prev) => prev.filter((task) => task.id !== scheduleId));
    if (detailTaskId === scheduleId) {
      setDetailTaskId(null);
      setSelectedOperatorIds([]);
      setNoteInput("");
    }

    try {
      await fetchPlannerData(selectedWeekStart);
    } catch {
      setErrorMessage("計画は外しましたが、表示の更新に失敗しました。週を切り替えてください。");
    }
  }, [detailTaskId, selectedWeekStart]);

  const closeDetailPanel = useCallback(() => {
    setDetailTaskId(null);
    setSelectedOperatorIds([]);
    setNoteInput("");
  }, []);

  const openDetailPanel = useCallback(
    (task: ScheduledTask) => {
      setDetailTaskId(task.id);
      const fromNames = memberIdsFromDoneNames(task.doneByMemberNames, teamMembers);
      const fromFirst = task.doneByMember?.id ? [task.doneByMember.id] : [];
      setSelectedOperatorIds(fromNames.length > 0 ? fromNames : fromFirst);
      setNoteInput(task.note ?? "");
    },
    [teamMembers],
  );

  const openPlanDialog = useCallback((equipmentId: number) => {
    setPlanTargetEquipmentId(equipmentId);
    setPlanDayInput(selectedDay);
    setPlanSlotInput(DEFAULT_TIME_SLOT);
  }, [selectedDay]);

  const closePlanDialog = useCallback(() => {
    setPlanTargetEquipmentId(null);
  }, []);

  const openMoveDialog = useCallback((task: ScheduledTask) => {
    setMoveTargetTaskId(task.id);
    setMoveDayInput((task.day as (typeof DAYS)[number]) ?? DAYS[0]);
    setMoveSlotInput((TIME_SLOTS as readonly string[]).includes(task.slot) ? (task.slot as TimeSlot) : DEFAULT_TIME_SLOT);
  }, []);

  const closeMoveDialog = useCallback(() => {
    setMoveTargetTaskId(null);
  }, []);

  const completePlannedQuick = useCallback(async (task: ScheduledTask) => {
    setPulseTaskId(task.id);
    const minHighlight = new Promise((resolve) => {
      window.setTimeout(resolve, 450);
    });
    try {
      const response = await fetch(`/api/schedules/${task.id}/complete`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamMemberIds: [], note: task.note ?? "" }),
      });
      await minHighlight;
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setErrorMessage(data.error ?? "実行の記録に失敗しました。");
        return;
      }
      const data = (await response.json()) as { schedule: ScheduledTask };
      setScheduledTasks((prev) =>
        prev.map((t) => (t.id === task.id ? data.schedule : t)),
      );
    } catch {
      setErrorMessage("実行の記録に失敗しました。");
    } finally {
      setPulseTaskId(null);
    }
  }, []);

  const handlePlannedCardClick = useCallback(
    (task: ScheduledTask) => {
      if (task.status !== "planned") return;
      if (slotDragActiveRef.current) return;
      if (plannedTapTimerRef.current) {
        window.clearTimeout(plannedTapTimerRef.current);
      }
      plannedTapTimerRef.current = window.setTimeout(() => {
        plannedTapTimerRef.current = null;
        void completePlannedQuick(task);
      }, 320);
    },
    [completePlannedQuick],
  );

  const handleScheduleDragStart = useCallback((scheduleId: number) => {
    slotDragActiveRef.current = true;
    setActiveDragScheduleId(scheduleId);
  }, []);

  const handleScheduleDragEnd = useCallback(() => {
    window.setTimeout(() => {
      slotDragActiveRef.current = false;
      setActiveDragScheduleId(null);
    }, 100);
  }, []);

  const handleDragOverUnscheduled = useCallback((event: DragEvent) => {
    event.preventDefault();
  }, []);

  const handleDropOnUnscheduled = useCallback(
    (event: DragEvent) => {
      const text = event.dataTransfer.getData("text/plain").trim();
      const match = /^schedule:(\d+)$/.exec(text);
      if (!match) return;
      event.preventDefault();
      const scheduleId = Number(match[1]);
      void removeSchedule(scheduleId);
      setActiveDragScheduleId(null);
    },
    [removeSchedule],
  );

  const saveDetailPanel = useCallback(async () => {
    if (detailTaskId == null) return;
    const task = scheduledTasks.find((t) => t.id === detailTaskId);
    if (!task) return;

    if (task.status === "planned") {
      const response = await fetch(`/api/schedules/${task.id}/complete`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamMemberIds: selectedOperatorIds,
          note: noteInput,
        }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setErrorMessage(data.error ?? "保存に失敗しました。");
        return;
      }
      const data = (await response.json()) as { schedule: ScheduledTask };
      setScheduledTasks((prev) =>
        prev.map((t) => (t.id === task.id ? data.schedule : t)),
      );
      closeDetailPanel();
      return;
    }

    const response = await fetch(`/api/schedules/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        teamMemberIds: selectedOperatorIds,
        note: noteInput,
      }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setErrorMessage(data.error ?? "保存に失敗しました。");
      return;
    }
    const data = (await response.json()) as { schedule: ScheduledTask };
    setScheduledTasks((prev) =>
      prev.map((t) => (t.id === task.id ? data.schedule : t)),
    );
    closeDetailPanel();
  }, [
    closeDetailPanel,
    detailTaskId,
    noteInput,
    scheduledTasks,
    selectedOperatorIds,
  ]);

  const savePlanDialog = useCallback(async () => {
    if (planTargetEquipmentId == null) return;
    const ok = await createSchedule(planTargetEquipmentId, planDayInput, planSlotInput);
    if (!ok) return;
    setTimetableView("day");
    setSelectedDay(planDayInput);
    setPendingScrollTarget({ day: planDayInput, slot: planSlotInput });
    closePlanDialog();
  }, [
    closePlanDialog,
    createSchedule,
    planDayInput,
    planSlotInput,
    planTargetEquipmentId,
  ]);

  const saveMoveDialog = useCallback(async () => {
    if (moveTargetTaskId == null) return;
    const ok = await moveSchedule(moveTargetTaskId, moveDayInput, moveSlotInput);
    if (!ok) return;
    closeMoveDialog();
  }, [closeMoveDialog, moveDayInput, moveSchedule, moveSlotInput, moveTargetTaskId]);

  useEffect(() => {
    return () => {
      if (plannedTapTimerRef.current) {
        window.clearTimeout(plannedTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (detailTaskId == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDetailPanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailTaskId, closeDetailPanel]);

  const detailTask = useMemo(
    () => scheduledTasks.find((t) => t.id === detailTaskId) ?? null,
    [detailTaskId, scheduledTasks],
  );
  const detailEquipment =
    detailTask != null ? equipmentById[detailTask.equipmentId] ?? null : null;
  const planTargetEquipment =
    planTargetEquipmentId != null ? equipmentById[planTargetEquipmentId] ?? null : null;
  const moveTargetTask =
    moveTargetTaskId != null
      ? scheduledTasks.find((task) => task.id === moveTargetTaskId) ?? null
      : null;
  const moveTargetEquipment =
    moveTargetTask != null ? equipmentById[moveTargetTask.equipmentId] ?? null : null;

  if (isLoading) {
    return (
      <main className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto max-w-7xl rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          読み込み中...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <AppBrandHeader
          pageTitle="今週の計画"
          description={
            advancePullInMode ? (
              <>
                <span className="rounded-md bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800">
                  前倒し
                </span>
                ：青色のカードは次週で期限が来る項目です。今週に既に計画があっても表示されます（別の日時枠へドラッグして、さらに来週分を前倒しできます）。
              </>
            ) : (
            ""
            )
          }
        >
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-blue-100 px-3 py-1 font-medium text-blue-800">
              計画済み {scheduledTasks.length} 件
            </span>
            <span className="rounded-full bg-emerald-100 px-3 py-1 font-medium text-emerald-800">
              実行済み {doneCount} 件
            </span>
          </div>
          {errorMessage ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
              {errorMessage}
            </p>
          ) : null}
        </AppBrandHeader>

        <AiPlannerPanel
          weekStartIso={selectedWeekStart.toISOString()}
          onApplied={async () => {
            try {
              await fetchPlannerData(selectedWeekStart);
            } catch {
              setErrorMessage("AI提案の反映後、表示の更新に失敗しました。");
            }
          }}
        />

        <section className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <aside
            className={`space-y-4 rounded-xl transition-[box-shadow] duration-200 ${
              activeDragScheduleId != null
                ? "ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-50"
                : ""
            }`}
            onDragOver={handleDragOverUnscheduled}
            onDrop={handleDropOnUnscheduled}
          >
            <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 shadow-sm md:bg-white">
              {activeDragScheduleId != null ? (
                <p className="mb-2 rounded-md bg-sky-100 px-2 py-1.5 text-center text-xs font-medium text-sky-900">
                  ここにドロップすると計画を外せます
                </p>
              ) : null}
              <div className="mb-1 text-[11px] font-medium text-slate-500">
                作業名で絞り込み
              </div>
              <div className="mb-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setAdvancePullInMode(false)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium ring-1 transition-colors ${
                    !advancePullInMode
                      ? "bg-slate-700 text-white ring-slate-700"
                      : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                  }`}
                >
                  今週の未計画
                </button>
                <button
                  type="button"
                  onClick={() => setAdvancePullInMode(true)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium ring-1 transition-colors ${
                    advancePullInMode
                      ? "bg-sky-100 font-semibold text-sky-900 ring-sky-400"
                      : "bg-white text-sky-800 ring-sky-200 hover:bg-sky-50"
                  }`}
                >
                  前倒し（来週分）
                </button>
              </div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">未計画のメンテナンス</h2>
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                    advancePullInMode
                      ? "bg-sky-100 text-sky-900"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {(advancePullInMode ? unscheduledEquipmentsForward : unscheduledEquipments).length}{" "}
                  件
                </span>
              </div>
              {advancePullInMode ? (
                <p className="mb-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                  <span className="font-semibold">表示中:</span>{" "}
                  {formatWeekLabel(forwardWeekStart)} で期限が来るうち、次週の枠に未計画のもの
                </p>
              ) : null}
              <div className="mb-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTaskTypeTab("ALL")}
                  className={`rounded px-2 py-1 text-xs ring-1 ${
                    selectedTaskTypeTab === "ALL"
                      ? advancePullInMode
                        ? "bg-sky-800 text-white ring-sky-800"
                        : "bg-slate-700 text-white ring-slate-700"
                      : advancePullInMode
                        ? "bg-white text-sky-800 ring-sky-200 hover:bg-sky-50"
                        : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                  }`}
                >
                  すべて
                </button>
                {taskTypeTabs.map((taskType) => (
                  <button
                    key={taskType}
                    type="button"
                    onClick={() => setSelectedTaskTypeTab(taskType)}
                    className={`rounded px-2 py-1 text-xs ring-1 ${
                      selectedTaskTypeTab === taskType
                        ? advancePullInMode
                          ? "bg-sky-800 text-white ring-sky-800"
                          : "bg-slate-700 text-white ring-slate-700"
                        : advancePullInMode
                          ? "bg-white text-sky-800 ring-sky-200 hover:bg-sky-50"
                          : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {taskType}
                  </button>
                ))}
              </div>

              {forwardError && advancePullInMode ? (
                <p className="mb-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800">
                  {forwardError}
                </p>
              ) : null}

              {advancePullInMode && !forwardError ? (
                forwardLoading ? (
                  <p className="text-sm text-sky-700">来週分を読み込み中…</p>
                ) : unscheduledEquipmentsForward.length === 0 ? (
                  <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
                    次週で期限が来る項目はないか、すでに次週のタイムテーブルに計画済みです。
                  </p>
                ) : (
                  <div className="space-y-3 md:space-y-3">
                    {filteredUnscheduledEquipments.map((row, index) => {
                      const equipment = row.equipment;
                      return (
                        <div
                          key={`${equipment.id}-fwd-${row.requestIndex}`}
                          draggable
                          onDragStart={() => setActiveDragEquipmentId(equipment.id)}
                          onDragEnd={() => setActiveDragEquipmentId(null)}
                          className={`cursor-grab rounded-lg border border-sky-200 border-l-4 border-l-sky-600 p-3 shadow-sm active:cursor-grabbing ${
                            index % 2 === 0 ? "bg-sky-50" : "bg-sky-100/80"
                          }`}
                        >
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-sky-950">
                            {equipment.name}
                          </p>
                          <span className="rounded-full bg-sky-200/90 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                            前倒し
                          </span>
                          {row.requestTotal > 1 ? (
                            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-sky-900">
                              {row.requestIndex}/{row.requestTotal}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs">
                          <span className="rounded bg-sky-100 px-2 py-1 text-sky-900">
                            {equipment.taskType}
                          </span>
                          <span className="rounded bg-sky-200/80 px-2 py-1 text-sky-900">
                            {equipment.cycleLabel}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-sky-800/90">
                          前回実施:{" "}
                          {new Date(equipment.lastDoneAt).toLocaleDateString("ja-JP", {
                            year: "numeric",
                            month: "2-digit",
                            day: "2-digit",
                            weekday: "short",
                          })}
                        </p>
                        <button
                          type="button"
                          onClick={() => openPlanDialog(equipment.id)}
                          className="mt-3 w-full rounded bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                        >
                          この項目を計画する
                        </button>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : allDone ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                  今週対象のメンテナンスはすべて実行済みです。
                </p>
              ) : allPlanned ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  今週対象のメンテナンスはすべて計画済みです。
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredUnscheduledEquipments.map((row, index) => {
                    const equipment = row.equipment;
                    return (
                      <div
                        key={`${equipment.id}-now-${row.requestIndex}`}
                        draggable
                        onDragStart={() => setActiveDragEquipmentId(equipment.id)}
                        onDragEnd={() => setActiveDragEquipmentId(null)}
                        className={`cursor-grab rounded-lg border border-slate-200 border-l-4 p-3 shadow-sm active:cursor-grabbing ${taskTypeAccentBorder(equipment.taskType)} ${listCardStripeBg(index)}`}
                      >
                      <p className="text-sm font-semibold text-slate-900">
                        {equipment.name}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="rounded bg-blue-100 px-2 py-1 text-blue-700">
                          {equipment.taskType}
                        </span>
                        {row.requestTotal > 1 ? (
                          <span className="rounded bg-amber-100 px-2 py-1 text-amber-800">
                            未計画 {row.requestIndex}/{row.requestTotal}
                          </span>
                        ) : null}
                        <span className="rounded bg-violet-100 px-2 py-1 text-violet-700">
                          {equipment.cycleLabel}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        前回実施:{" "}
                        {new Date(equipment.lastDoneAt).toLocaleDateString("ja-JP", {
                          year: "numeric",
                          month: "2-digit",
                          day: "2-digit",
                          weekday: "short",
                        })}
                      </p>
                      <button
                        type="button"
                        onClick={() => openPlanDialog(equipment.id)}
                        className="mt-3 w-full rounded bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        この項目を計画する
                      </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>

          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-4 shadow-sm md:bg-white">
            <h2 className="mb-3 text-lg font-semibold text-slate-900">タイムテーブル</h2>
            <div
              className={`mb-4 flex flex-col gap-3 rounded-lg border bg-slate-50 p-3 transition-[box-shadow,background-color] duration-300 md:flex-row md:items-center md:justify-between ${
                weekStripHighlight
                  ? "border-sky-300 bg-sky-50 shadow-md ring-2 ring-sky-300/80"
                  : "border-slate-200"
              }`}
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      relativeWeekPhrase === "今週"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {relativeWeekPhrase}
                  </span>
                  {weekRefreshing ? (
                    <span
                      className="text-xs font-medium text-sky-700 animate-pulse"
                      aria-live="polite"
                    >
                      この週のデータを読み込み中…
                    </span>
                  ) : null}
                </div>
                <span className="text-lg font-bold tracking-wide text-slate-800">
                  対象週: {formatWeekLabel(selectedWeekStart)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={weekRefreshing}
                  onClick={() =>
                    setSelectedWeekStart((prev) => new Date(prev.getTime() - DAY_MS * 7))
                  }
                  className={weekNavButtonClass(weekNavMatchesPrev, false)}
                >
                  ← 前週
                </button>
                <button
                  type="button"
                  disabled={weekRefreshing}
                  onClick={() => setSelectedWeekStart(getWeekStart(new Date()))}
                  className={weekNavButtonClass(
                    relativeWeekPhrase === "今週",
                    true,
                  )}
                >
                  今週
                </button>
                <button
                  type="button"
                  disabled={weekRefreshing}
                  onClick={() =>
                    setSelectedWeekStart((prev) => new Date(prev.getTime() + DAY_MS * 7))
                  }
                  className={weekNavButtonClass(weekNavMatchesNext, false)}
                >
                  次週 →
                </button>
              </div>
            </div>

            <div className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-slate-800">非稼働日</h3>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  非稼働にした日は、メンテ周期のカウントから外します
                </p>
              </div>

              <button
                type="button"
                onClick={() => void setWholeWeekNonOperating()}
                disabled={bulkSettingOffDays}
                className="mb-3 w-full rounded-lg bg-slate-100 px-3 py-2.5 text-center text-xs font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {bulkSettingOffDays
                  ? "更新中…"
                  : DAYS.every((day) => isDayNonOperating(day))
                    ? "この週の一括非稼働を取り消す"
                    : "この週を一括で非稼働にする"}
              </button>

              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {DAYS.map((day) => {
                  const off = isDayNonOperating(day);
                  const isSaturday = day === "土";
                  return (
                    <button
                      key={`off-${day}`}
                      type="button"
                      onClick={() => void toggleDayNonOperating(day)}
                      aria-pressed={off}
                      className={`flex min-h-[3.5rem] flex-col items-center justify-center rounded-lg px-1 py-2 ring-1 transition-colors ${
                        off
                          ? "bg-rose-50 text-rose-900 ring-rose-300"
                          : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span className="text-base font-bold leading-none">{day}</span>
                      <span
                        className={`mt-1 text-center text-[10px] font-medium leading-tight ${
                          off ? "text-rose-800" : "text-slate-600"
                        }`}
                      >
                        {isSaturday
                          ? off
                            ? "非稼働"
                            : "休出"
                          : off
                            ? "非稼働"
                            : "稼働"}
                      </span>
                      {isSaturday && off ? (
                        <span className="mt-0.5 text-[9px] text-rose-700/80">標準</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-200 text-sm font-bold text-slate-700">
                  日
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-700">日曜日</p>
                  <p className="text-[11px] text-slate-500">常に非稼働（変更不可）</p>
                </div>
              </div>
            </div>

            <div className="mb-4 space-y-3 md:hidden">
              <div
                className="flex rounded-lg border border-slate-200 bg-white p-0.5"
                role="tablist"
                aria-label="表示モード"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={timetableView === "day"}
                  onClick={() => setTimetableView("day")}
                  className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    timetableView === "day"
                      ? "bg-slate-800 text-white"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  1日
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={timetableView === "week"}
                  onClick={() => setTimetableView("week")}
                  className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    timetableView === "week"
                      ? "bg-slate-800 text-white"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  週間
                </button>
              </div>

              {timetableView === "day" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {DAYS.map((day) => {
                      const isTodayInWeek =
                        relativeWeekPhrase === "今週" && todayDayLabel === day;
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => setSelectedDay(day)}
                          className={`min-w-[2.75rem] rounded-lg px-3 py-2 text-sm font-semibold ring-1 transition-colors ${
                            selectedDay === day
                              ? "bg-blue-600 text-white ring-blue-600"
                              : isTodayInWeek
                                ? "bg-emerald-50 text-emerald-900 ring-emerald-300 hover:bg-emerald-100"
                                : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={relativeWeekPhrase !== "今週" || !todayDayLabel}
                      onClick={() => {
                        if (todayDayLabel) setSelectedDay(todayDayLabel);
                      }}
                      className="rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-900 ring-1 ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      今日
                    </button>
                  </div>
                  <p className="text-sm font-medium text-slate-700">
                    {formatSelectedDayLabel(selectedWeekStart, selectedDay)}
                  </p>
                </div>
              ) : null}
            </div>

            {timetableView === "day" ? (
              <div
                className={`md:hidden transition-opacity duration-200 ${
                  weekRefreshing ? "pointer-events-none opacity-40" : "opacity-100"
                }`}
              >
                <DayTimetableView
                  day={selectedDay}
                  scheduledTasks={scheduledTasks}
                  equipmentById={equipmentById}
                  activeDragEquipmentId={activeDragEquipmentId}
                  activeDragScheduleId={activeDragScheduleId}
                  pulseTaskId={pulseTaskId}
                  onDrop={handleDrop}
                  onPlannedClick={handlePlannedCardClick}
                  onScheduleDragStart={handleScheduleDragStart}
                  onScheduleDragEnd={handleScheduleDragEnd}
                  onTaskMoveClick={openMoveDialog}
                  onTaskEditClick={openDetailPanel}
                  onTaskRemoveClick={(task) => {
                    void removeSchedule(task.id);
                  }}
                />
              </div>
            ) : null}

            <div
              className={`relative grid min-w-[860px] grid-cols-7 gap-2 text-sm transition-opacity duration-200 ${
                timetableView === "week" ? "grid" : "hidden"
              } md:grid ${
                weekRefreshing ? "pointer-events-none opacity-40" : "opacity-100"
              }`}
            >
              <div />
              {DAYS.map((day) => (
                <div
                  key={day}
                  className="rounded-md bg-slate-100 py-2 text-center font-semibold text-slate-700"
                >
                  {day}
                </div>
              ))}

              {TIME_SLOTS.map((slot) => (
                <TimeSlotRow
                  key={slot}
                  slot={slot}
                  days={DAYS}
                  scheduledTasks={scheduledTasks}
                  equipmentById={equipmentById}
                  activeDragEquipmentId={activeDragEquipmentId}
                  activeDragScheduleId={activeDragScheduleId}
                  pulseTaskId={pulseTaskId}
                  onDrop={handleDrop}
                  onPlannedClick={handlePlannedCardClick}
                  onScheduleDragStart={handleScheduleDragStart}
                  onScheduleDragEnd={handleScheduleDragEnd}
                  onTaskMoveClick={openMoveDialog}
                  onTaskEditClick={openDetailPanel}
                  onTaskRemoveClick={(task) => {
                    void removeSchedule(task.id);
                  }}
                />
              ))}
            </div>
          </section>
        </section>

        {planTargetEquipment ? (
          <div
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
            onClick={closePlanDialog}
            role="presentation"
          >
            <div
              className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <h3 className="text-base font-bold text-slate-900">計画する枠を選択</h3>
              <p className="mt-1 text-xs text-slate-600">{planTargetEquipment.name}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-700">
                  曜日
                  <select
                    value={planDayInput}
                    onChange={(e) => setPlanDayInput(e.target.value as (typeof DAYS)[number])}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-sm"
                  >
                    {DAYS.map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-700">
                  時刻
                  <select
                    value={planSlotInput}
                    onChange={(e) =>
                      setPlanSlotInput(e.target.value as TimeSlot)
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-sm"
                  >
                    {TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closePlanDialog}
                  className="rounded bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-300"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => void savePlanDialog()}
                  className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
                >
                  計画する
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {moveTargetTask && moveTargetEquipment ? (
          <div
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
            onClick={closeMoveDialog}
            role="presentation"
          >
            <div
              className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <h3 className="text-base font-bold text-slate-900">計画を移動</h3>
              <p className="mt-1 text-xs text-slate-600">{moveTargetEquipment.name}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-700">
                  曜日
                  <select
                    value={moveDayInput}
                    onChange={(e) => setMoveDayInput(e.target.value as (typeof DAYS)[number])}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-sm"
                  >
                    {DAYS.map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-700">
                  時刻
                  <select
                    value={moveSlotInput}
                    onChange={(e) =>
                      setMoveSlotInput(e.target.value as TimeSlot)
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-sm"
                  >
                    {TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeMoveDialog}
                  className="rounded bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-300"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => void saveMoveDialog()}
                  className="rounded bg-violet-600 px-4 py-2 text-sm text-white hover:bg-violet-700"
                >
                  移動する
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {detailTask && detailEquipment ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={closeDetailPanel}
            role="presentation"
          >
            <div
              className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="detail-dialog-title"
            >
              <p className="text-xs font-medium text-slate-500">班員・メモ（任意）</p>
              <h3 id="detail-dialog-title" className="mt-1 text-lg font-bold text-slate-900">
                編集対象
              </h3>
              <div
                className={`mt-3 rounded border p-3 ${
                  detailTask.status === "done"
                    ? "border-emerald-300 bg-emerald-100"
                    : "border-amber-200 bg-amber-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{detailEquipment.name}</p>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      detailTask.status === "done"
                        ? "bg-emerald-200 text-emerald-900"
                        : "bg-amber-200 text-amber-900"
                    }`}
                  >
                    {detailTask.status === "done" ? "実行済み" : "予定"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-700">{detailEquipment.taskType}</p>
                <p className="mt-1 text-[11px] text-slate-600">
                  {detailTask.day} / {detailTask.slot}
                </p>
                {detailTask.doneAt ? (
                  <p className="mt-1 text-[11px] text-slate-600">
                    実行時刻: {formatDoneAtDisplay(detailTask.doneAt)}
                  </p>
                ) : null}
              </div>
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="mb-2 text-xs font-medium text-slate-700">実施者</p>
                <div className="flex flex-wrap gap-1.5">
                  {teamMembers.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() =>
                        setSelectedOperatorIds((prev) =>
                          prev.includes(member.id)
                            ? prev.filter((idValue) => idValue !== member.id)
                            : [...prev, member.id],
                        )
                      }
                      className={`rounded px-2.5 py-1 text-xs ring-1 ${
                        selectedOperatorIds.includes(member.id)
                          ? "bg-blue-600 text-white ring-blue-600"
                          : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {member.name}
                    </button>
                  ))}
                </div>
              </div>
              <label className="mt-4 block text-xs font-medium text-slate-700">
                メモ
                <input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="任意"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-sm text-slate-800 outline-none focus:border-blue-400"
                />
              </label>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={closeDetailPanel}
                  className="rounded bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                >
                  閉じる
                </button>
                <button
                  type="button"
                  onClick={() => void saveDetailPanel()}
                  className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}

function SlotScheduleCard({
  task,
  equipment,
  pulseTaskId,
  onPlannedClick,
  onTaskEditClick,
  onTaskMoveClick,
  onTaskRemoveClick,
  onScheduleDragStart,
  onScheduleDragEnd,
}: {
  task: ScheduledTask;
  equipment: Equipment;
  pulseTaskId: number | null;
  onPlannedClick: (task: ScheduledTask) => void;
  onTaskEditClick: (task: ScheduledTask) => void;
  onTaskMoveClick: (task: ScheduledTask) => void;
  onTaskRemoveClick: (task: ScheduledTask) => void;
  onScheduleDragStart: (scheduleId: number) => void;
  onScheduleDragEnd: () => void;
}) {
  return (
    <div
      role="presentation"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", `schedule:${task.id}`);
        e.dataTransfer.effectAllowed = "move";
        onScheduleDragStart(task.id);
      }}
      onDragEnd={() => onScheduleDragEnd()}
      onClick={() => {
        if (task.status === "planned") {
          onPlannedClick(task);
        }
      }}
      className={`cursor-grab select-none rounded-lg border border-l-4 p-3 shadow-sm active:cursor-grabbing ${
        pulseTaskId === task.id
          ? "border-sky-400 border-l-sky-600 bg-sky-50 shadow-md ring-2 ring-sky-400/90"
          : task.status === "done"
            ? "border-emerald-300 border-l-emerald-600 bg-emerald-50"
            : "border-amber-300 border-l-amber-500 bg-amber-50/90"
      }`}
    >
      <p className="text-xs font-semibold text-slate-900">{equipment.name}</p>
      <p className="mt-1 text-[11px] text-slate-700">{equipment.taskType}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {task.status === "planned" ? (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTaskMoveClick(task);
              }}
              className="rounded bg-violet-100 px-2 py-1 text-[11px] font-medium text-violet-800"
            >
              移動
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTaskRemoveClick(task);
              }}
              className="rounded bg-rose-100 px-2 py-1 text-[11px] font-medium text-rose-800"
            >
              外す
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTaskEditClick(task);
            }}
            className="rounded bg-emerald-100 px-2 py-1 text-[11px] font-medium text-emerald-800"
          >
            編集
          </button>
        )}
      </div>
      {task.status === "done" && task.doneAt ? (
        <>
          <div className="mt-1.5 rounded bg-white/70 p-1.5 text-[11px] text-emerald-900">
            <p>実行済み: {formatDoneAtDisplay(task.doneAt)}</p>
            <p>
              実施者:{" "}
              {task.doneByMemberNames || task.doneByMember?.name || "（未登録）"}
            </p>
            {task.note ? <p>メモ: {task.note}</p> : null}
          </div>
          <p className="mt-1 text-[10px] text-emerald-900/75">編集ボタンで班員・メモを変更</p>
        </>
      ) : (
        <p className="mt-1.5 text-[10px] leading-snug text-amber-900/80">タップで実行済み</p>
      )}
    </div>
  );
}

function DayTimetableView({
  day,
  scheduledTasks,
  equipmentById,
  activeDragEquipmentId,
  activeDragScheduleId,
  pulseTaskId,
  onDrop,
  onPlannedClick,
  onTaskEditClick,
  onTaskMoveClick,
  onTaskRemoveClick,
  onScheduleDragStart,
  onScheduleDragEnd,
}: {
  day: DayLabel;
  scheduledTasks: ScheduledTask[];
  equipmentById: Record<number, Equipment>;
  activeDragEquipmentId: number | null;
  activeDragScheduleId: number | null;
  pulseTaskId: number | null;
  onDrop: (day: string, slot: string) => void;
  onPlannedClick: (task: ScheduledTask) => void;
  onTaskEditClick: (task: ScheduledTask) => void;
  onTaskMoveClick: (task: ScheduledTask) => void;
  onTaskRemoveClick: (task: ScheduledTask) => void;
  onScheduleDragStart: (scheduleId: number) => void;
  onScheduleDragEnd: () => void;
}) {
  return (
    <div className="space-y-4">
      {TIME_SLOTS.map((slot) => (
        <DaySlotCell
          key={slot}
          day={day}
          slot={slot}
          scheduledTasks={scheduledTasks}
          equipmentById={equipmentById}
          activeDragEquipmentId={activeDragEquipmentId}
          activeDragScheduleId={activeDragScheduleId}
          pulseTaskId={pulseTaskId}
          onDrop={onDrop}
          onPlannedClick={onPlannedClick}
          onTaskEditClick={onTaskEditClick}
          onTaskMoveClick={onTaskMoveClick}
          onTaskRemoveClick={onTaskRemoveClick}
          onScheduleDragStart={onScheduleDragStart}
          onScheduleDragEnd={onScheduleDragEnd}
        />
      ))}
    </div>
  );
}

function DaySlotCell({
  day,
  slot,
  scheduledTasks,
  equipmentById,
  activeDragEquipmentId,
  activeDragScheduleId,
  pulseTaskId,
  onDrop,
  onPlannedClick,
  onTaskEditClick,
  onTaskMoveClick,
  onTaskRemoveClick,
  onScheduleDragStart,
  onScheduleDragEnd,
}: {
  day: DayLabel;
  slot: string;
  scheduledTasks: ScheduledTask[];
  equipmentById: Record<number, Equipment>;
  activeDragEquipmentId: number | null;
  activeDragScheduleId: number | null;
  pulseTaskId: number | null;
  onDrop: (day: string, slot: string) => void;
  onPlannedClick: (task: ScheduledTask) => void;
  onTaskEditClick: (task: ScheduledTask) => void;
  onTaskMoveClick: (task: ScheduledTask) => void;
  onTaskRemoveClick: (task: ScheduledTask) => void;
  onScheduleDragStart: (scheduleId: number) => void;
  onScheduleDragEnd: () => void;
}) {
  const tasksWithEquipment = useMemo(
    () =>
      scheduledTasks
        .filter((t) => t.day === day && t.slot === slot)
        .sort((a, b) => a.id - b.id)
        .map((task) => ({
          task,
          equipment: equipmentById[task.equipmentId],
        }))
        .filter(
          (row): row is { task: ScheduledTask; equipment: Equipment } => row.equipment != null,
        ),
    [day, equipmentById, scheduledTasks, slot],
  );

  return (
    <section
      id={getSlotAnchorId(day, slot, "day")}
      className="rounded-xl border border-slate-200/80 bg-slate-200/40 p-2 md:border-transparent md:bg-transparent md:p-0"
    >
      <h3 className="mb-2 rounded-lg bg-slate-300/50 px-3 py-2.5 text-center text-sm font-bold tracking-wide text-slate-800 md:bg-slate-100 md:font-semibold md:text-slate-700">
        {slot}
      </h3>
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={() => onDrop(day, slot)}
        className={`min-h-24 rounded-lg border p-2 transition md:rounded-md md:p-3 ${
          activeDragEquipmentId
            ? "border-blue-300 bg-blue-50"
            : activeDragScheduleId
              ? "border-violet-200 bg-violet-50/60"
              : "border-slate-300 bg-slate-100/90 md:border-slate-200 md:bg-white"
        }`}
      >
        {tasksWithEquipment.length === 0 ? (
          <p className="flex min-h-16 items-center justify-center text-center text-sm text-slate-400">
            {activeDragEquipmentId ? "ここにドロップ" : "未割り当て"}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {tasksWithEquipment.map(({ task, equipment }) => (
              <SlotScheduleCard
                key={task.id}
                task={task}
                equipment={equipment}
                pulseTaskId={pulseTaskId}
                onPlannedClick={onPlannedClick}
                onTaskEditClick={onTaskEditClick}
                onTaskMoveClick={onTaskMoveClick}
                onTaskRemoveClick={onTaskRemoveClick}
                onScheduleDragStart={onScheduleDragStart}
                onScheduleDragEnd={onScheduleDragEnd}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function TimeSlotRow({
  slot,
  days,
  scheduledTasks,
  equipmentById,
  activeDragEquipmentId,
  activeDragScheduleId,
  pulseTaskId,
  onDrop,
  onPlannedClick,
  onTaskEditClick,
  onTaskMoveClick,
  onTaskRemoveClick,
  onScheduleDragStart,
  onScheduleDragEnd,
}: {
  slot: string;
  days: readonly string[];
  scheduledTasks: ScheduledTask[];
  equipmentById: Record<number, Equipment>;
  activeDragEquipmentId: number | null;
  activeDragScheduleId: number | null;
  pulseTaskId: number | null;
  onDrop: (day: string, slot: string) => void;
  onPlannedClick: (task: ScheduledTask) => void;
  onTaskEditClick: (task: ScheduledTask) => void;
  onTaskMoveClick: (task: ScheduledTask) => void;
  onTaskRemoveClick: (task: ScheduledTask) => void;
  onScheduleDragStart: (scheduleId: number) => void;
  onScheduleDragEnd: () => void;
}) {
  const [expandedCell, setExpandedCell] = useState<{ day: string; slot: string } | null>(null);
  const [popoverPos, setPopoverPos] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const anchorRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const makeCellKey = useCallback((day: string) => `${day}|${slot}`, [slot]);

  const updatePopoverPos = useCallback(() => {
    if (!expandedCell) {
      setPopoverPos(null);
      return;
    }
    const key = makeCellKey(expandedCell.day);
    const el = anchorRefs.current.get(key);
    if (!el) {
      setPopoverPos(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setPopoverPos({ left: r.left, top: r.top, width: r.width });
  }, [expandedCell, makeCellKey]);

  useLayoutEffect(() => {
    updatePopoverPos();
  }, [updatePopoverPos, scheduledTasks]);

  useEffect(() => {
    if (!expandedCell) return;
    const onScrollOrResize = () => updatePopoverPos();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [expandedCell, updatePopoverPos]);

  useEffect(() => {
    if (!expandedCell) return;
    const key = makeCellKey(expandedCell.day);
    const onDocMouseDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t)) return;
      if (anchorRefs.current.get(key)?.contains(t)) return;
      setExpandedCell(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpandedCell(null);
    };
    document.addEventListener("mousedown", onDocMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [expandedCell, makeCellKey]);

  const expandedTasksWithEquipment = useMemo(() => {
    if (!expandedCell) return [];
    return scheduledTasks
      .filter((t) => t.day === expandedCell.day && t.slot === expandedCell.slot)
      .sort((a, b) => a.id - b.id)
      .map((task) => ({
        task,
        equipment: equipmentById[task.equipmentId],
      }))
      .filter(
        (row): row is { task: ScheduledTask; equipment: Equipment } => row.equipment != null,
      );
  }, [expandedCell, equipmentById, scheduledTasks]);

  const handleTaskEditClick = useCallback(
    (task: ScheduledTask) => {
      setExpandedCell(null);
      onTaskEditClick(task);
    },
    [onTaskEditClick],
  );

  const expandedPopover =
    expandedCell &&
    popoverPos &&
    expandedTasksWithEquipment.length > 0 &&
    typeof document !== "undefined"
      ? createPortal(
          <div
            ref={popoverRef}
            className="box-border max-h-[min(70vh,26rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-2xl ring-1 ring-black/10"
            style={{
              position: "fixed",
              left: popoverPos.left,
              top:
                popoverPos.top > window.innerHeight - popoverPos.top
                  ? popoverPos.top - 8
                  : popoverPos.top + 8,
              width: Math.min(
                typeof window !== "undefined" ? window.innerWidth - 16 : 9999,
                Math.max(popoverPos.width, 220),
              ),
              maxHeight: Math.min(
                416,
                Math.max(
                  160,
                  popoverPos.top > window.innerHeight - popoverPos.top
                    ? popoverPos.top - 16
                    : window.innerHeight - popoverPos.top - 16,
                ),
              ),
              transform:
                popoverPos.top > window.innerHeight - popoverPos.top
                  ? "translateY(-100%)"
                  : "translateY(0)",
              zIndex: 70,
            }}
          >
            <div className="flex flex-col gap-2">
              {expandedTasksWithEquipment.map(({ task, equipment }) => (
                <SlotScheduleCard
                  key={task.id}
                  task={task}
                  equipment={equipment}
                  pulseTaskId={pulseTaskId}
                  onPlannedClick={onPlannedClick}
                  onTaskEditClick={handleTaskEditClick}
                  onTaskMoveClick={onTaskMoveClick}
                  onTaskRemoveClick={onTaskRemoveClick}
                  onScheduleDragStart={onScheduleDragStart}
                  onScheduleDragEnd={onScheduleDragEnd}
                />
              ))}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {expandedPopover}
      <div className="rounded-md bg-slate-100 px-2 py-3 text-center font-medium text-slate-700">
        {slot}
      </div>
      {days.map((day) => {
        const tasksInCell = scheduledTasks
          .filter((t) => t.day === day && t.slot === slot)
          .sort((a, b) => a.id - b.id);
        const tasksWithEquipment = tasksInCell
          .map((task) => ({
            task,
            equipment: equipmentById[task.equipmentId],
          }))
          .filter(
            (row): row is { task: ScheduledTask; equipment: Equipment } =>
              row.equipment != null,
          );

        const ck = makeCellKey(day);

        return (
          <div
            id={getSlotAnchorId(day, slot, "week")}
            key={`${day}-${slot}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => onDrop(day, slot)}
            className={`relative min-h-28 rounded-md border p-2 transition ${
              activeDragEquipmentId
                ? "border-blue-300 bg-blue-50"
                : activeDragScheduleId
                  ? "border-violet-200 bg-violet-50/60"
                  : "border-slate-200 bg-white"
            }`}
          >
            {tasksWithEquipment.length === 1 ? (
              <SlotScheduleCard
                task={tasksWithEquipment[0].task}
                equipment={tasksWithEquipment[0].equipment}
                pulseTaskId={pulseTaskId}
                onPlannedClick={onPlannedClick}
                onTaskEditClick={handleTaskEditClick}
                onTaskMoveClick={onTaskMoveClick}
                onTaskRemoveClick={onTaskRemoveClick}
                onScheduleDragStart={onScheduleDragStart}
                onScheduleDragEnd={onScheduleDragEnd}
              />
            ) : tasksWithEquipment.length > 1 ? (
              <div
                ref={(el) => {
                  anchorRefs.current.set(ck, el);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setExpandedCell((prev) =>
                      prev?.day === day && prev.slot === slot ? null : { day, slot },
                    );
                  }
                }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("[data-drag-handle]")) return;
                  setExpandedCell((prev) =>
                    prev?.day === day && prev.slot === slot ? null : { day, slot },
                  );
                }}
                className="flex min-h-[4.5rem] cursor-pointer flex-col gap-1 rounded-md border border-transparent px-0.5 py-0.5 text-left outline-none hover:border-slate-200 hover:bg-slate-50/80 focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <p className="text-center text-[10px] text-slate-400">
                  {tasksWithEquipment.length} 件
                </p>
                <div className="flex flex-col gap-1">
                  {tasksWithEquipment.map(({ task, equipment }) => (
                    <div
                      key={task.id}
                      className="flex items-center gap-1.5 rounded border border-slate-200/70 bg-slate-50/80 px-1.5 py-1"
                    >
                      <span
                        data-drag-handle
                        role="presentation"
                        draggable
                        title="ドラッグで枠を移動"
                        className="shrink-0 cursor-grab select-none rounded px-0.5 text-xs leading-none text-slate-400 hover:bg-slate-200/70 active:cursor-grabbing"
                        onClick={(e) => e.stopPropagation()}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", `schedule:${task.id}`);
                          e.dataTransfer.effectAllowed = "move";
                          onScheduleDragStart(task.id);
                        }}
                        onDragEnd={() => onScheduleDragEnd()}
                      >
                        ⋮⋮
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500">
                        <span className="font-medium text-slate-600">{equipment.name}</span>
                        <span className="text-slate-400"> · </span>
                        <span>{equipment.taskType}</span>
                      </span>
                      {task.status === "done" ? (
                        <span className="shrink-0 rounded bg-emerald-100/90 px-1 py-0.5 text-[9px] font-medium text-emerald-800">
                          済
                        </span>
                      ) : (
                        <span className="shrink-0 rounded bg-amber-100/90 px-1 py-0.5 text-[9px] font-medium text-amber-800">
                          予
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="flex min-h-[4.5rem] items-center justify-center text-center text-xs text-slate-400">
                {activeDragEquipmentId ? "ここにドロップ" : "未割り当て"}
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}
