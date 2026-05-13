"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  DROPPABLE_POOL_ID,
  eqDragId,
  parseDragId,
  parseSlotDropId,
  schDragId,
  slotDropId,
} from "@/lib/planner-dnd-ids";

type Equipment = {
  id: number;
  name: string;
  location: string;
  taskType: string;
  cycleLabel: string;
  lastDoneAt: string;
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

const DAYS = ["月", "火", "水", "木", "金"] as const;
const TIME_SLOTS = ["08:00", "10:00", "13:00", "15:00"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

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

/** 実行済みの「実施者」文字列から班員 ID を推測（編集ダイアログの初期選択用） */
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

function DraggableEquipmentCard({
  equipment,
  className,
  children,
}: {
  equipment: Equipment;
  className: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: eqDragId(equipment.id),
  });
  const style = transform
    ? { transform: `translate3d(${transform.x}px,${transform.y}px,0)` }
    : undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={`touch-manipulation ${className} ${isDragging ? "opacity-55" : ""}`}
    >
      {children}
    </div>
  );
}

function PlannerDropPool({
  scheduleDragActive,
  children,
}: {
  scheduleDragActive: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: DROPPABLE_POOL_ID });
  return (
    <div
      ref={setNodeRef}
      className={`space-y-4 rounded-xl transition-[box-shadow] duration-200 ${
        scheduleDragActive
          ? isOver
            ? "bg-sky-50/90 ring-2 ring-sky-500 ring-offset-2 ring-offset-slate-50"
            : "ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-50"
          : ""
      }`}
    >
      {children}
    </div>
  );
}

function ScheduleDragHandle({
  scheduleId,
  disabled,
  title = "長押ししてドラッグで枠を移動",
}: {
  scheduleId: number;
  disabled?: boolean;
  title?: string;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: schDragId(scheduleId),
    disabled: disabled ?? false,
  });
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      title={title}
      aria-label={title}
      data-drag-handle
      className={`flex h-11 w-9 shrink-0 touch-none items-center justify-center rounded-md border border-slate-200 bg-white text-sm text-slate-500 shadow-sm select-none ${
        disabled ? "cursor-default opacity-40" : "cursor-grab active:cursor-grabbing"
      } ${isDragging ? "opacity-60" : ""}`}
    >
      ⋮⋮
    </button>
  );
}

function DroppableTimeCell({
  day,
  slot,
  activeDragEquipmentId,
  activeDragScheduleId,
  children,
}: {
  day: string;
  slot: string;
  activeDragEquipmentId: number | null;
  activeDragScheduleId: number | null;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: slotDropId(day, slot),
  });
  return (
    <div
      ref={setNodeRef}
      className={`relative min-h-28 rounded-md border p-2 transition ${
        activeDragEquipmentId
          ? isOver
            ? "border-blue-500 bg-blue-100 ring-2 ring-blue-400"
            : "border-blue-300 bg-blue-50"
          : activeDragScheduleId
            ? isOver
              ? "border-violet-400 bg-violet-100 ring-2 ring-violet-400"
              : "border-violet-200 bg-violet-50/60"
            : "border-slate-200 bg-white"
      }`}
    >
      {children}
    </div>
  );
}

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
  const [dragOverlayLabel, setDragOverlayLabel] = useState<string | null>(null);
  const [pulseTaskId, setPulseTaskId] = useState<number | null>(null);
  const plannedTapTimerRef = useRef<number | null>(null);
  const slotDragActiveRef = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 10 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
  );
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

  const scheduledEquipmentIds = new Set(
    scheduledTasks.map((task) => task.equipmentId),
  );
  const unscheduledEquipments = equipmentList.filter(
    (equipment) => !scheduledEquipmentIds.has(equipment.id),
  );

  const scheduledEquipmentIdsForward = useMemo(
    () => new Set(forwardSchedules.map((t) => t.equipmentId)),
    [forwardSchedules],
  );
  /** 次週で期限が来る設備のうち、次週の枠にまだ入っていないもの（今週に何件入っていても表示） */
  const unscheduledEquipmentsForward = useMemo(
    () => forwardEquipment.filter((eq) => !scheduledEquipmentIdsForward.has(eq.id)),
    [forwardEquipment, scheduledEquipmentIdsForward],
  );

  const taskTypeTabs = useMemo(() => {
    const source = advancePullInMode ? unscheduledEquipmentsForward : unscheduledEquipments;
    return Array.from(new Set(source.map((equipment) => equipment.taskType)));
  }, [advancePullInMode, unscheduledEquipments, unscheduledEquipmentsForward]);

  const filteredUnscheduledEquipments = useMemo(() => {
    const source = advancePullInMode ? unscheduledEquipmentsForward : unscheduledEquipments;
    return selectedTaskTypeTab === "ALL"
      ? source
      : source.filter((equipment) => equipment.taskType === selectedTaskTypeTab);
  }, [
    advancePullInMode,
    unscheduledEquipments,
    unscheduledEquipmentsForward,
    selectedTaskTypeTab,
  ]);
  const doneCount = scheduledTasks.filter((task) => task.status === "done").length;
  const totalDueCount = equipmentList.length;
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
    };
    setEquipmentList(data.equipment);
    setTeamMembers(data.teamMembers);
    setScheduledTasks(data.schedules);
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

  const dropEquipmentOnCell = useCallback(
    async (equipmentId: number, day: string, slotStr: string) => {
      const response = await fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          equipmentId,
          day,
          slot: slotStr,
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
    },
    [selectedWeekStart],
  );

  const moveScheduleToSlot = useCallback(async (scheduleId: number, day: string, slotStr: string) => {
    const response = await fetch(`/api/schedules/${scheduleId}/slot`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day, slot: slotStr }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setErrorMessage(data.error ?? "枠の移動に失敗しました。");
      return;
    }
    const data = (await response.json()) as { schedule: ScheduledTask };
    setScheduledTasks((prev) => prev.map((t) => (t.id === scheduleId ? data.schedule : t)));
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

  const handleTaskCardEdit = useCallback(
    (task: ScheduledTask) => {
      if (plannedTapTimerRef.current) {
        window.clearTimeout(plannedTapTimerRef.current);
        plannedTapTimerRef.current = null;
      }
      openDetailPanel(task);
    },
    [openDetailPanel],
  );

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const parsed = parseDragId(String(event.active.id));
      if (parsed?.type === "equipment") {
        setActiveDragEquipmentId(parsed.equipmentId);
        const eq = equipmentList.find((e) => e.id === parsed.equipmentId);
        setDragOverlayLabel(eq?.name ?? "設備");
        return;
      }
      if (parsed?.type === "schedule") {
        slotDragActiveRef.current = true;
        setActiveDragScheduleId(parsed.scheduleId);
        const task = scheduledTasks.find((t) => t.id === parsed.scheduleId);
        const eq = task ? equipmentById[task.equipmentId] : undefined;
        setDragOverlayLabel(eq?.name ?? "計画");
      }
    },
    [equipmentById, equipmentList, scheduledTasks],
  );

  const handleDragCancel = useCallback(() => {
    window.setTimeout(() => {
      slotDragActiveRef.current = false;
    }, 0);
    setActiveDragEquipmentId(null);
    setActiveDragScheduleId(null);
    setDragOverlayLabel(null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      window.setTimeout(() => {
        slotDragActiveRef.current = false;
      }, 0);
      setActiveDragEquipmentId(null);
      setActiveDragScheduleId(null);
      setDragOverlayLabel(null);

      const { active, over } = event;
      if (!over) return;

      const activeParsed = parseDragId(String(active.id));
      const overId = String(over.id);

      if (activeParsed?.type === "equipment") {
        const slotInfo = parseSlotDropId(overId);
        if (slotInfo) {
          void dropEquipmentOnCell(activeParsed.equipmentId, slotInfo.day, slotInfo.slot);
        }
        return;
      }

      if (activeParsed?.type === "schedule") {
        if (overId === DROPPABLE_POOL_ID) {
          void removeSchedule(activeParsed.scheduleId);
          return;
        }
        const slotInfo = parseSlotDropId(overId);
        if (slotInfo) {
          void moveScheduleToSlot(activeParsed.scheduleId, slotInfo.day, slotInfo.slot);
        }
      }
    },
    [dropEquipmentOnCell, moveScheduleToSlot, removeSchedule],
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
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <main className="min-h-screen bg-slate-50 p-6">
        <div className="mx-auto max-w-7xl space-y-4">
        <header className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="text-2xl font-bold text-slate-900">
              今週のメンテナンス計画
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/maintenance-items"
                className="rounded bg-slate-700 px-3 py-2 text-sm text-white hover:bg-slate-800"
              >
                メンテ項目設定
              </Link>
              <Link
                href="/members"
                className="rounded bg-slate-700 px-3 py-2 text-sm text-white hover:bg-slate-800"
              >
                班員マスタ
              </Link>
              <Link
                href="/history"
                className="rounded bg-slate-700 px-3 py-2 text-sm text-white hover:bg-slate-800"
              >
                実行履歴
              </Link>
            </div>
          </div>
          <p className="text-sm text-slate-600">
            {advancePullInMode ? (
              <>
                <span className="rounded-md bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800">
                  前倒し
                </span>
                ：青色のカードは次週で期限が来る項目です。今週に既に計画があっても表示されます（別の日時枠へドラッグして、さらに来週分を前倒しできます）。
              </>
            ) : (
              "未計画のカードをタイムテーブルへドラッグして計画（タブレットは長押しでドラッグ開始）"
            )}
          </p>
          <div className="flex gap-2 pt-1 text-xs">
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
        </header>

        <section className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <aside>
            <PlannerDropPool scheduleDragActive={activeDragScheduleId != null}>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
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
                  <div className="space-y-3">
                    {filteredUnscheduledEquipments.map((equipment) => (
                      <DraggableEquipmentCard
                        key={equipment.id}
                        equipment={equipment}
                        className="cursor-grab rounded-lg border border-sky-200 bg-sky-50 p-3 shadow-sm active:cursor-grabbing"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-sky-950">
                            {equipment.name}
                          </p>
                          <span className="rounded-full bg-sky-200/90 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                            前倒し
                          </span>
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
                      </DraggableEquipmentCard>
                    ))}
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
                  {filteredUnscheduledEquipments.map((equipment) => (
                    <DraggableEquipmentCard
                      key={equipment.id}
                      equipment={equipment}
                      className="cursor-grab rounded-lg border border-slate-200 bg-slate-50 p-3 active:cursor-grabbing"
                    >
                      <p className="text-sm font-semibold text-slate-900">
                        {equipment.name}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="rounded bg-blue-100 px-2 py-1 text-blue-700">
                          {equipment.taskType}
                        </span>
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
                    </DraggableEquipmentCard>
                  ))}
                </div>
              )}
            </div>
            </PlannerDropPool>
          </aside>

          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold text-slate-900">
              週間タイムテーブル
            </h2>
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
            <div
              className={`relative grid min-w-[720px] grid-cols-6 gap-2 text-sm transition-opacity duration-200 ${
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
                  onPlannedClick={handlePlannedCardClick}
                  onEditTask={handleTaskCardEdit}
                />
              ))}
            </div>
          </section>
        </section>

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
      <DragOverlay dropAnimation={null}>
        {dragOverlayLabel ? (
          <div className="pointer-events-none max-w-[min(90vw,20rem)] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 shadow-lg">
            {dragOverlayLabel}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function SlotScheduleCard({
  task,
  equipment,
  pulseTaskId,
  onPlannedClick,
  onEditTask,
  scheduleDragDisabled,
}: {
  task: ScheduledTask;
  equipment: Equipment;
  pulseTaskId: number | null;
  onPlannedClick: (task: ScheduledTask) => void;
  onEditTask: (task: ScheduledTask) => void;
  scheduleDragDisabled?: boolean;
}) {
  const borderClass =
    pulseTaskId === task.id
      ? "border-sky-400 bg-sky-50 shadow-md ring-2 ring-sky-400/90"
      : task.status === "done"
        ? "border-emerald-300 bg-emerald-100"
        : "border-amber-200 bg-amber-50";

  return (
    <div className={`flex gap-2 rounded border p-2 select-none ${borderClass}`}>
      <ScheduleDragHandle scheduleId={task.id} disabled={scheduleDragDisabled} />
      <div
        className={`min-w-0 flex-1 touch-manipulation ${
          task.status === "planned" ? "cursor-pointer" : ""
        }`}
        onClick={() => {
          if (task.status === "planned") {
            onPlannedClick(task);
          }
        }}
        role={task.status === "planned" ? "button" : undefined}
        tabIndex={task.status === "planned" ? 0 : undefined}
        onKeyDown={(e) => {
          if (task.status !== "planned") return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPlannedClick(task);
          }
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-slate-900">{equipment.name}</p>
          {task.status === "done" ? (
            <button
              type="button"
              className="shrink-0 rounded-md bg-emerald-600 px-2.5 py-2 text-[10px] font-semibold leading-none text-white hover:bg-emerald-700 sm:py-1.5"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onEditTask(task);
              }}
            >
              編集
            </button>
          ) : null}
        </div>
        <p className="mt-1 text-[11px] text-slate-700">{equipment.taskType}</p>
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
            <p className="mt-1 text-[10px] text-emerald-900/75">「編集」で班員・メモを変更</p>
          </>
        ) : (
          <p className="mt-1.5 text-[10px] leading-snug text-amber-900/80">タップで実行済み</p>
        )}
      </div>
    </div>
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
  onPlannedClick,
  onEditTask,
}: {
  slot: string;
  days: readonly string[];
  scheduledTasks: ScheduledTask[];
  equipmentById: Record<number, Equipment>;
  activeDragEquipmentId: number | null;
  activeDragScheduleId: number | null;
  pulseTaskId: number | null;
  onPlannedClick: (task: ScheduledTask) => void;
  onEditTask: (task: ScheduledTask) => void;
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
    const targetOutside = (t: Node) => {
      if (popoverRef.current?.contains(t)) return false;
      if (anchorRefs.current.get(key)?.contains(t)) return false;
      return true;
    };
    const onDocMouseDown = (e: MouseEvent) => {
      if (!targetOutside(e.target as Node)) return;
      setExpandedCell(null);
    };
    const onDocPointerDown = (e: PointerEvent) => {
      if (!targetOutside(e.target as Node)) return;
      setExpandedCell(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpandedCell(null);
    };
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("pointerdown", onDocPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("pointerdown", onDocPointerDown);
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

  const handleEditFromPopover = useCallback(
    (task: ScheduledTask) => {
      setExpandedCell(null);
      onEditTask(task);
    },
    [onEditTask],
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
                  onEditTask={handleEditFromPopover}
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
        const popoverOpenHere = expandedCell?.day === day && expandedCell?.slot === slot;

        return (
          <DroppableTimeCell
            key={`${day}-${slot}`}
            day={day}
            slot={slot}
            activeDragEquipmentId={activeDragEquipmentId}
            activeDragScheduleId={activeDragScheduleId}
          >
            {tasksWithEquipment.length === 1 ? (
              <SlotScheduleCard
                task={tasksWithEquipment[0].task}
                equipment={tasksWithEquipment[0].equipment}
                pulseTaskId={pulseTaskId}
                onPlannedClick={onPlannedClick}
                onEditTask={onEditTask}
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
                  {tasksWithEquipment.length} 件（タップで一覧）
                </p>
                <div className="flex flex-col gap-1">
                  {tasksWithEquipment.map(({ task, equipment }) => (
                    <div
                      key={task.id}
                      className="flex items-center gap-2 rounded border border-slate-200/70 bg-slate-50/80 px-1 py-1"
                    >
                      <ScheduleDragHandle
                        scheduleId={task.id}
                        disabled={popoverOpenHere}
                      />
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
          </DroppableTimeCell>
        );
      })}
    </>
  );
}
