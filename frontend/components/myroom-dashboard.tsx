"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, LineChart, RefreshCw } from "lucide-react";
import { WeatherIcon } from "@/lib/weather-icon";
import { AppSettingsSheet } from "@/components/app-settings-sheet";
import { NotificationSettingsSheet } from "@/components/notification-settings-sheet";
import { LifeSettingsSheet } from "@/components/life-settings-sheet";
import { RemoteButtonSettingsSheet } from "@/components/remote-button-settings-sheet";
import { SettingsIconButton } from "@/components/ui/settings-icon-button";
import { AppLoadingScreen } from "@/components/app-loading-screen";
import { LoginScreen } from "@/components/login-screen";
import { IslandHero } from "@/components/island-hero";
import { IslandSettingsSheet } from "@/components/island-settings-sheet";
import { RoomRow, type MetricsDisplayState } from "@/components/room-row";
import { ShioMark } from "@/components/shio-mark";
import { TrendPanel } from "@/components/trend-panel";
import { BillCard } from "@/components/bill-card";
import { PrinterCard } from "@/components/printer-card";
import { FilamentSheet } from "@/components/filament-sheet";
import { ComingSoonCard } from "@/components/coming-soon-card";
import { GarbageCard } from "@/components/garbage-card";
import { NativeWidgetSnapshotSync } from "@/components/native-widget-snapshot-sync";
import { PowerCard } from "@/components/power-card";
import { RemoteCard, type RemoteAirconEntry } from "@/components/remote-card";
import { BillDetailPanel } from "@/components/bill-detail-panel";
import { PowerDetailPanel } from "@/components/power-detail-panel";
import { OutdoorDetailPanel } from "@/components/outdoor-detail-panel";
import { VersionHistoryDialog } from "@/components/version-history-dialog";
import { AirconControlPanel } from "@/components/aircon-control-panel";
import { AirconDetailPanel } from "@/components/aircon-detail-panel";
import {
  fetchBillsSummary,
  fetchBambuPrinter,
  fetchDashboardData,
  fetchDevices,
  fetchEnergyBreakdown,
  fetchFilament,
  fetchIslandItems,
  setIslandItemOnIsland,
  deleteIslandItem,
  fetchGarbageSchedule,
  fetchOutdoorLocations,
  fetchOutdoorLocationsWeather,
  fetchAirconUnitsResponse,
  fetchRemoteButtons,
  fetchSensorsStatus,
  saveRemoteConfig,
} from "@/lib/api";
import {
  buildDashboardOfflineSnapshot,
  isOffline,
  loadDashboardOfflineSnapshot,
  overlayBackgroundSensors,
  saveDashboardOfflineSnapshot,
  type BackgroundSensorReading,
  type DashboardOfflineSnapshot,
} from "@/lib/offline-cache";
import { pickIslandReadings } from "@/lib/island-status";
import { useChartHistory } from "@/lib/use-chart-history";
import { useElementHeight } from "@/lib/use-element-height";
import {
  buildAirconReadings,
  buildIndoorReadings,
  buildOutdoorLocationReadings,
  pickCardReadings,
  buildCo2CardRow,
  type MetricReading,
} from "@/lib/device-metrics";
import {
  DISPLAY_ORDER_CHANGED_EVENT,
  buildDefaultDisplayOrder,
  normalizeDisplayOrder,
  orderItemKey,
  outdoorOrderKey,
  type DisplayOrderItem,
  type OutdoorOrderContext,
} from "@/lib/display-order";
import {
  buildDefaultChartColors,
  CHART_COLORS_CHANGED_EVENT,
  getDeviceChartColor,
  type ChartColorSettings,
} from "@/lib/chart-colors";
import {
  buildDefaultChartLineVisibility,
  loadChartLineVisibility,
  saveChartLineVisibility,
  type ChartLineVisibilitySettings,
} from "@/lib/chart-line-visibility";
import {
  filterDisplayOrderByVisibility,
  getVisibleChartDeviceIds,
  getVisibleSensorDeviceIds,
  isAirconRoomVisible,
  isAirconTargetVisible,
  isHiddenKeyVisible,
  setHiddenKeyVisible,
  applyHiddenDevicesToLineVisibility,
  VISIBLE_DEVICES_CHANGED_EVENT,
} from "@/lib/visible-devices";
import {
  COMING_SOON_CARDS,
  BILL_CARD_KEY,
  COMING_SOON_SECTION_KEY,
  DASHBOARD_SECTION_LABELS,
  ENERGY_CARD_KEY,
  GARBAGE_CARD_KEY,
  REMOTE_CARD_KEY,
  PRINTER_CARD_KEY,
} from "@/lib/dashboard-sections";
import type { BambuPrinterResponse } from "@/lib/bambu";
import type { FilamentPayload } from "@/lib/filament";
import type { IslandItem } from "@/lib/island-items";
import { buildGarbageHighlight, type GarbageSchedule } from "@/lib/garbage";
import {
  NATIVE_BACKGROUND_SENSORS_EVENT,
  parseNativeBackgroundSensors,
  requestNativeBackgroundSensors,
  type WidgetSnapshot,
} from "@/lib/native-app";
import { buildWidgetGarbageDays } from "@/lib/widget-garbage";
import { buildWidgetAircons } from "@/lib/widget-aircon";
import { buildWidgetRemoteButtons } from "@/lib/widget-remote-buttons";
import { buildWidgetSensors, pickDefaultWidgetSensor } from "@/lib/widget-sensors";
import { buildWidgetEnergy } from "@/lib/widget-energy";
import {
  countRemoteButtons,
  countVisibleRemoteButtons,
  type RemoteButtons,
  type RemoteConfigUpdate,
} from "@/lib/remote";
import {
  buildDefaultLifeCardOrder,
  getOrderedLifeCards,
} from "@/lib/life-card-order";
import { STALE_ALERT_EXCLUDED_CHANGED_EVENT } from "@/components/device-visibility-page";
import { LightStatusBadge } from "@/components/light-status-badge";
import { getLightThreshold, resolveDeviceLightStatus } from "@/lib/light-status";
import {
  loadUiSettingsFromServer,
  getDefaultUiSettings,
  saveHiddenDevicesToServer,
  saveLifeCardOrderToServer,
  saveIslandAppliancesToServer,
} from "@/lib/ui-settings-client";
import { pickRenamableEnergySources } from "@/lib/energy";
import {
  applyDailyStatsInheritance,
  getLocationName,
  isPredecessorDevice,
} from "@/lib/device-inheritance";
import { AuthError, signOutThisApp } from "@/lib/auth";
import { initializeNativeNotifications } from "@/lib/native-notifications";
import { initializeNativeDeviceToken } from "@/lib/native-device-token";
import { resolveAuthGate, useAuthState } from "@/lib/use-auth";
import { APP_VERSION } from "@/lib/app-version";
import {
  AIRCON_CHART_DEVICE_ID,
  buildAirconStatusPill,
  getSensorDeviceIds,
  formatOutdoorApiLabel,
  outdoorLocationWeatherFromLatest,
  pickOutdoorLatestSource,
  PRIMARY_SENSOR_DEVICE_ID,
  resolveAirconDataLoadStatus,
  resolveLatestDataLoadStatus,
  resolveOutdoorLocationLoadStatus,
  type AirconControlState,
  type AirconData,
  type AirconUnitInfo,
  type ChartMetric,
  type ChartViewRange,
  type DailyStat,
  type DeviceDataLoadStatus,
  type DeviceInfo,
  type EnergyBreakdown,
  type IslandAppliances,
  type LatestData,
  type OutdoorLocationEntry,
  type OutdoorLocationWeather,
  type SensorDeviceStatus,
  type UtilityBillSummary,
} from "@/lib/types";

const DeviceDetailPanel = dynamic(
  () =>
    import("@/components/device-detail-panel").then((module) => module.DeviceDetailPanel),
  { ssr: false }
);

function resolveMetricsDisplayState(
  readings: readonly MetricReading[],
  loadStatus: DeviceDataLoadStatus | undefined,
  dashboardDataLoaded: boolean
): MetricsDisplayState {
  if (readings.length > 0) return "ready";
  if (!dashboardDataLoaded) return "loading";
  if (loadStatus === "error") return "error";
  return "empty";
}

function buildLoadStatusFromLatest(
  latestByDevice: Record<number, LatestData | null>,
  deviceIds: readonly number[]
): Record<number, DeviceDataLoadStatus> {
  const status: Record<number, DeviceDataLoadStatus> = {};
  for (const deviceId of deviceIds) {
    status[deviceId] = resolveLatestDataLoadStatus(latestByDevice[deviceId], false);
  }
  return status;
}

export function MyRoomDashboard() {
  const { isAuthenticated, setIsAuthenticated } = useAuthState();
  // ヘッダーを fixed にしたので、同じ高さの余白を本文の前に置く（#513）
  const [headerBarRef, headerBarHeight] = useElementHeight<HTMLDivElement>();
  const [latestByDevice, setLatestByDevice] = useState<Record<number, LatestData | null>>(
    {}
  );
  const [dailyStatsByDevice, setDailyStatsByDevice] = useState<
    Record<number, DailyStat[]>
  >({});
  const [refreshing, setRefreshing] = useState(false);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("temperature");
  const [viewRange, setViewRange] = useState<ChartViewRange>("day");
  const [dailyLimit, setDailyLimit] = useState(7);
  // 屋外の地点は複数登録できる（#308）。#321でカードも地点ごとに1枚並べる
  const [outdoorLocations, setOutdoorLocations] = useState<OutdoorLocationEntry[]>([]);
  const [outdoorWeatherById, setOutdoorWeatherById] = useState<
    Record<string, OutdoorLocationWeather>
  >({});
  const [outdoorWeatherFailed, setOutdoorWeatherFailed] = useState(false);
  const [outdoorPanelOpen, setOutdoorPanelOpen] = useState(false);
  /** 押した屋外カードの地点。詳細パネルはこの地点を選んだ状態で開く（#321） */
  const [outdoorPanelLocationId, setOutdoorPanelLocationId] = useState<string | null>(null);
  const [trendPanelOpen, setTrendPanelOpen] = useState(false);
  const [devicePanelOpen, setDevicePanelOpen] = useState(false);
  const [devicePanelId, setDevicePanelId] = useState(PRIMARY_SENSOR_DEVICE_ID);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  const [notificationSettingsOpen, setNotificationSettingsOpen] = useState(false);
  const [sensorStatuses, setSensorStatuses] = useState<SensorDeviceStatus[]>([]);
  const [staleThresholdMinutes, setStaleThresholdMinutes] = useState<number | null>(null);
  const [garbageSchedule, setGarbageSchedule] = useState<GarbageSchedule | null>(null);
  const [garbageError, setGarbageError] = useState(false);
  const [bambuPrinter, setBambuPrinter] = useState<BambuPrinterResponse | null>(null);
  const [bambuError, setBambuError] = useState(false);
  // フィラメント在庫（#445）。プリンターの接続とは別に取り、取れなかったときは欄を出さない
  const [filament, setFilament] = useState<FilamentPayload | null>(null);
  const [filamentOpen, setFilamentOpen] = useState(false);
  const [remoteButtons, setRemoteButtons] = useState<RemoteButtons | null>(null);
  const [remoteError, setRemoteError] = useState(false);
  const [energyBreakdown, setEnergyBreakdown] = useState<EnergyBreakdown | null>(null);
  const [energyError, setEnergyError] = useState(false);
  const [energyPanelOpen, setEnergyPanelOpen] = useState(false);
  const [billSummary, setBillSummary] = useState<UtilityBillSummary | null>(null);
  const [billError, setBillError] = useState(false);
  const [billPanelOpen, setBillPanelOpen] = useState(false);
  const [staleAlertDismissed, setStaleAlertDismissed] = useState(false);
  const [staleAlertExcludedKeys, setStaleAlertExcludedKeys] = useState<Set<string>>(() => new Set());
  const [displayOrder, setDisplayOrder] = useState<DisplayOrderItem[]>(() =>
    buildDefaultDisplayOrder()
  );
  const [hiddenDeviceKeys, setHiddenDeviceKeys] = useState<Set<string>>(() => new Set());
  // 「暮らし」のカードを並べる順（#283）。見出しの設定アイコンから変える
  const [lifeCardOrder, setLifeCardOrder] = useState<string[]>(() =>
    buildDefaultLifeCardOrder()
  );
  const [lifeSettingsOpen, setLifeSettingsOpen] = useState(false);
  const [islandAppliances, setIslandAppliances] = useState<IslandAppliances>({});
  // 趣味の飾り（#956）。null は未取得
  const [islandItems, setIslandItems] = useState<IslandItem[] | null>(null);
  const [islandSettingsOpen, setIslandSettingsOpen] = useState(false);
  const [remoteSheetOpen, setRemoteSheetOpen] = useState(false);
  const [chartColors, setChartColors] = useState<ChartColorSettings>(() =>
    buildDefaultChartColors()
  );
  const [defaultLineVisibility, setDefaultLineVisibility] =
    useState<ChartLineVisibilitySettings>(() => buildDefaultChartLineVisibility());
  // デバイスID -> 照明の点灯とみなす照度（lx）。設定したデバイスだけがバッジを持つ（#258）
  const [lightThresholds, setLightThresholds] = useState<Record<string, number>>({});

  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [airconLatest, setAirconLatest] = useState<AirconData | null>(null);
  const [airconUnits, setAirconUnits] = useState<AirconUnitInfo[]>([]);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [offlineSnapshot, setOfflineSnapshot] = useState<DashboardOfflineSnapshot | null>(
    null
  );
  /**
   * 起動直後に、端末に残した前回のデータを出しているあいだ true（#735）。取り直しが終わると false。
   * オフライン表示（`isOfflineMode`）とは別で、裏では取り直しを続けている
   */
  const [isCachedPreview, setIsCachedPreview] = useState(false);
  /** 前回のデータ（起動直後の先出し・オフライン）を出していて、いまの状態とは限らない */
  const showingCachedData = isOfflineMode || isCachedPreview;
  const showingCachedRef = useRef(false);
  /** iOSアプリが閉じている間に取っておいたセンサーの値（#735）。前回のデータへ重ねる */
  const backgroundSensorsRef = useRef<BackgroundSensorReading[]>([]);
  /** サーバーから表示設定を読めたか。読めていれば、前回のデータに入っている設定で上書きしない */
  const uiSettingsLoadedRef = useRef(false);
  const [layoutReady, setLayoutReady] = useState(false);
  const [dashboardDataLoaded, setDashboardDataLoaded] = useState(false);
  const [latestLoadStatusByDevice, setLatestLoadStatusByDevice] = useState<
    Record<number, DeviceDataLoadStatus>
  >({});
  const [airconLoadStatus, setAirconLoadStatus] = useState<DeviceDataLoadStatus>("empty");
  // 白くまくんのログイン情報がバックエンドに無ければ操作パネルを出さない（#213）
  const [airconControlEnabled, setAirconControlEnabled] = useState(false);
  const [airconControlOpen, setAirconControlOpen] = useState(false);
  const [airconDetailOpen, setAirconDetailOpen] = useState(false);

  const activeAirconId = airconLatest?.ac_id ?? 1;
  const airconChartTitle =
    airconLatest?.name ??
    airconUnits.find((unit) => unit.ac_id === activeAirconId)?.name ??
    "エアコン";

  const sensorDeviceIds = useMemo(() => getSensorDeviceIds(devices), [devices]);

  const primaryOutdoorLocation = useMemo(
    () => outdoorLocations.find((loc) => loc.is_primary) ?? outdoorLocations[0] ?? null,
    [outdoorLocations]
  );

  // 並び順・非表示のキーを地点ごとに引くための材料（#321）
  const outdoorOrderContext = useMemo<OutdoorOrderContext>(
    () => ({
      locationIds: outdoorLocations.map((loc) => loc.id),
      primaryId: primaryOutdoorLocation?.id ?? null,
    }),
    [outdoorLocations, primaryOutdoorLocation]
  );

  const effectiveLineVisibility = useMemo(
    () =>
      applyHiddenDevicesToLineVisibility(
        defaultLineVisibility,
        hiddenDeviceKeys,
        sensorDeviceIds,
        outdoorOrderKey(primaryOutdoorLocation?.id)
      ),
    [defaultLineVisibility, hiddenDeviceKeys, sensorDeviceIds, primaryOutdoorLocation]
  );

  const visibleSensorDeviceIds = useMemo(
    () => getVisibleSensorDeviceIds(sensorDeviceIds, hiddenDeviceKeys),
    [sensorDeviceIds, hiddenDeviceKeys]
  );

  const chartDeviceIds = useMemo(
    () => getVisibleChartDeviceIds(sensorDeviceIds, hiddenDeviceKeys),
    [sensorDeviceIds, hiddenDeviceKeys]
  );

  // 地点を足した直後は保存済みの並びにその地点が無い。設定を取り直さずに済むよう、
  // ここで毎回いまの地点一覧に照らして整える（#321）
  const normalizedDisplayOrder = useMemo(
    () => normalizeDisplayOrder(displayOrder, sensorDeviceIds, outdoorOrderContext),
    [displayOrder, sensorDeviceIds, outdoorOrderContext]
  );

  const visibleDisplayOrder = useMemo(
    () => filterDisplayOrderByVisibility(normalizedDisplayOrder, hiddenDeviceKeys),
    [normalizedDisplayOrder, hiddenDeviceKeys]
  );

  // 暮らしのカードは設定した順に並べ、隠したものだけを落とす（#283）
  const visibleLifeCards = useMemo(
    () =>
      getOrderedLifeCards(lifeCardOrder).filter((card) =>
        isHiddenKeyVisible(hiddenDeviceKeys, card.key)
      ),
    [lifeCardOrder, hiddenDeviceKeys]
  );

  // 「電気の操作」の行に出す説明。何件出ているかが分かると、編集を開く前に判断できる
  const remoteButtonSummary = useMemo(() => {
    const total = countRemoteButtons(remoteButtons);
    if (total === 0) return "操作するボタンが未設定です";
    return `ボタン${countVisibleRemoteButtons(remoteButtons)}件を表示中（全${total}件）`;
  }, [remoteButtons]);

  const comingSoonVisible = isHiddenKeyVisible(hiddenDeviceKeys, COMING_SOON_SECTION_KEY);

  const {
    historyData,
    historyLoading,
    awaitingLatest,
    loadingRange,
    historyEpoch,
    noMoreOlderData,
    resetAndLoad,
    refreshLatest,
    ensureVisibleRangeLoaded,
  } = useChartHistory(visibleSensorDeviceIds, viewRange, {
    airconAcId: activeAirconId,
    airconChartDeviceId: AIRCON_CHART_DEVICE_ID,
    devices,
    pollIntervalMs: 30000,
    offlineMode: isOfflineMode,
    offlineHistory: offlineSnapshot?.historyData ?? null,
    offlineCacheKey: offlineSnapshot?.cachedAt ?? null,
  });

  /**
   * 端末に残した前回のデータを画面へ出す。
   *
   * - `offline`: 取得できない（オフライン・通信の失敗）。「オフライン表示中」を出し、グラフもキャッシュから描く
   * - `preview`: 起動直後の先出し（#735）。裏では取り直しを続け、届いたら置き換わる
   *
   * 表示設定・暮らしのカードは、サーバーから取れているものを前回の値で上書きしない
   */
  const applyDashboardSnapshot = useCallback(
    (snapshot: DashboardOfflineSnapshot, mode: "offline" | "preview") => {
      const sensorIds = getSensorDeviceIds(snapshot.devices);
      setLatestByDevice(
        overlayBackgroundSensors(snapshot.latestByDevice, backgroundSensorsRef.current)
      );
      setDailyStatsByDevice(snapshot.dailyStatsByDevice);
      setAirconLatest(snapshot.airconLatest);
      setDevices(snapshot.devices);
      setAirconUnits(snapshot.airconUnits);
      setOutdoorLocations(snapshot.outdoorLocations ?? []);
      setOutdoorWeatherById(
        Object.fromEntries(
          (snapshot.outdoorWeathers ?? []).map((weather) => [weather.id, weather])
        )
      );
      setOutdoorWeatherFailed(false);
      setLatestLoadStatusByDevice(
        buildLoadStatusFromLatest(snapshot.latestByDevice, sensorIds)
      );
      setAirconLoadStatus(resolveAirconDataLoadStatus(snapshot.airconLatest, false));

      const ui = snapshot.uiSettings;
      if (ui && !uiSettingsLoadedRef.current) {
        setDisplayOrder(ui.displayOrder);
        setLifeCardOrder(ui.lifeCardOrder);
        setIslandAppliances(ui.islandAppliances ?? {});
        setChartColors(ui.chartColors);
        setHiddenDeviceKeys(new Set(ui.hiddenDeviceKeys));
        setStaleAlertExcludedKeys(new Set(ui.staleAlertExcludedKeys));
        setLightThresholds(ui.lightThresholds);
        setDefaultLineVisibility(loadChartLineVisibility(sensorIds));
      }
      const life = snapshot.life;
      if (life) {
        setGarbageSchedule((prev) => prev ?? life.garbageSchedule);
        setEnergyBreakdown((prev) => prev ?? life.energyBreakdown);
        setRemoteButtons((prev) => prev ?? life.remoteButtons);
        setBillSummary((prev) => prev ?? life.billSummary);
        setFilament((prev) => prev ?? life.filament);
        setIslandItems((prev) => prev ?? life.islandItems ?? null);
        setSensorStatuses((prev) => (prev.length ? prev : life.sensorStatuses));
        setStaleThresholdMinutes((prev) => prev ?? life.staleThresholdMinutes);
      }

      setDashboardDataLoaded(true);
      setLayoutReady(true);
      if (mode === "offline") {
        setOfflineSnapshot(snapshot);
        setIsOfflineMode(true);
        setIsCachedPreview(false);
      } else {
        setIsCachedPreview(true);
      }
    },
    []
  );

  const deviceNames = useMemo(() => {
    const names: Record<number, string> = {};
    for (const deviceId of sensorDeviceIds) {
      const device = devices.find((item) => item.id === deviceId);
      names[deviceId] =
        device?.name ??
        (deviceId === 1 ? "リビング" : deviceId === 2 ? "寝室" : `デバイス ${deviceId}`);
    }
    names[AIRCON_CHART_DEVICE_ID] = airconChartTitle;
    return names;
  }, [devices, sensorDeviceIds, airconChartTitle]);

  const reloadUiSettings = useCallback(async () => {
    try {
      const settings = await loadUiSettingsFromServer(sensorDeviceIds, outdoorOrderContext);
      setDisplayOrder(settings.displayOrder);
      setLifeCardOrder(settings.lifeCardOrder);
      setIslandAppliances(settings.islandAppliances);
      setChartColors(settings.chartColors);
      setHiddenDeviceKeys(settings.hiddenDeviceKeys);
      setStaleAlertExcludedKeys(settings.staleAlertExcludedKeys);
      setLightThresholds(settings.lightThresholds);
    } catch (err) {
      if (err instanceof AuthError) {
        setIsAuthenticated(false);
      }
    }
  }, [sensorDeviceIds, outdoorOrderContext, setIsAuthenticated]);

  const handleLifeCardOrderChange = useCallback(
    (order: string[]) => {
      setLifeCardOrder(order);
      void saveLifeCardOrderToServer(order).catch((err) => {
        if (err instanceof AuthError) setIsAuthenticated(false);
      });
    },
    [setIsAuthenticated]
  );

  const handleIslandAppliancesChange = useCallback(
    (appliances: IslandAppliances) => {
      setIslandAppliances(appliances);
      void saveIslandAppliancesToServer(appliances).catch((err) => {
        if (err instanceof AuthError) setIsAuthenticated(false);
      });
    },
    [setIsAuthenticated]
  );

  // 応答の一覧で置き換える。401 はログイン画面へ戻し、ほかの失敗はシートに出す
  const applyIslandItemChange = useCallback(
    async (change: Promise<IslandItem[]>) => {
      try {
        setIslandItems(await change);
      } catch (err) {
        if (err instanceof AuthError) setIsAuthenticated(false);
        throw err;
      }
    },
    [setIsAuthenticated]
  );

  const handleLifeCardVisibilityChange = useCallback(
    (key: string, visible: boolean) => {
      const next = setHiddenKeyVisible(hiddenDeviceKeys, key, visible);
      setHiddenDeviceKeys(next);
      void saveHiddenDevicesToServer(next).catch((err) => {
        if (err instanceof AuthError) setIsAuthenticated(false);
      });
    },
    [hiddenDeviceKeys, setIsAuthenticated]
  );

  /**
   * 「電気の操作」に並べるボタンの登録内容を保存する（#262）。
   * シートは保存の結果を見て閉じるため、失敗はシート側へ返す。
   */
  const handleRemoteConfigSave = useCallback(
    async (update: RemoteConfigUpdate) => {
      try {
        setRemoteButtons(await saveRemoteConfig(update));
      } catch (err) {
        if (err instanceof AuthError) setIsAuthenticated(false);
        throw err;
      }
    },
    [setIsAuthenticated]
  );

  useEffect(() => {
    if (!isAuthenticated) {
      setLayoutReady(false);
      setDashboardDataLoaded(false);
      return;
    }

    let cancelled = false;
    let bootstrapDone = false;
    // 前回のデータを先に出す（#735）。下の取得（設定類→データ）が揃うまで読み込み画面で待たせない。
    // 取得のほうが先に終わったときは出さない（新しい表示を古い値で戻さない）
    let previewSnapshot: DashboardOfflineSnapshot | null = null;
    uiSettingsLoadedRef.current = false;
    void loadDashboardOfflineSnapshot().then((snapshot) => {
      if (cancelled || bootstrapDone || !snapshot) return;
      previewSnapshot = snapshot;
      applyDashboardSnapshot(snapshot, "preview");
    });

    async function bootstrap() {
      try {
        const [fetchedDevices, fetchedAirconUnits, fetchedOutdoor] = await Promise.all([
          fetchDevices().catch(() => null),
          fetchAirconUnitsResponse().catch(() => null),
          fetchOutdoorLocations().catch(() => null),
        ]);
        if (cancelled) return;
        bootstrapDone = true;

        // 取れなかったものは、先に出している前回のデータの値を残す（無ければ空）
        const deviceList: DeviceInfo[] = fetchedDevices ?? previewSnapshot?.devices ?? [];
        const airconUnitsResponse = fetchedAirconUnits ?? {
          units: (previewSnapshot?.airconUnits ?? []) as AirconUnitInfo[],
          control_enabled: false,
        };
        const outdoorList: OutdoorLocationEntry[] =
          fetchedOutdoor ?? previewSnapshot?.outdoorLocations ?? [];

        const sensorIds = getSensorDeviceIds(deviceList);
        // 並び順・非表示のキーは地点ごとなので、地点の一覧が揃ってから設定を読む（#321）
        const outdoorContext: OutdoorOrderContext = {
          locationIds: outdoorList.map((loc) => loc.id),
          primaryId:
            (outdoorList.find((loc) => loc.is_primary) ?? outdoorList[0])?.id ?? null,
        };
        let settings = null;
        try {
          settings = await loadUiSettingsFromServer(sensorIds, outdoorContext);
          uiSettingsLoadedRef.current = true;
        } catch (err) {
          if (err instanceof AuthError) {
            setIsAuthenticated(false);
            return;
          }
          // 前回のデータに設定が入っていれば、既定の並びへ戻さずそれを出し続ける
          if (!previewSnapshot?.uiSettings) {
            settings = getDefaultUiSettings(sensorIds, outdoorContext);
          }
        }
        if (cancelled) return;

        setDevices(deviceList);
        setAirconUnits(airconUnitsResponse.units);
        setAirconControlEnabled(airconUnitsResponse.control_enabled);
        setOutdoorLocations(outdoorList);
        if (settings) {
          setDisplayOrder(settings.displayOrder);
          setLifeCardOrder(settings.lifeCardOrder);
          setIslandAppliances(settings.islandAppliances);
          setChartColors(settings.chartColors);
          setHiddenDeviceKeys(settings.hiddenDeviceKeys);
          setStaleAlertExcludedKeys(settings.staleAlertExcludedKeys);
          setLightThresholds(settings.lightThresholds);
          setDefaultLineVisibility(loadChartLineVisibility(sensorIds));
        }
        setLayoutReady(true);
      } catch {
        bootstrapDone = true;
        if (!cancelled) setLayoutReady(true);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, setIsAuthenticated, applyDashboardSnapshot]);

  useEffect(() => {
    const reloadVisibility = () => {
      void reloadUiSettings();
    };
    const reloadChartColors = () => {
      void reloadUiSettings();
    };

    window.addEventListener(VISIBLE_DEVICES_CHANGED_EVENT, reloadVisibility);
    window.addEventListener(CHART_COLORS_CHANGED_EVENT, reloadChartColors);
    window.addEventListener(DISPLAY_ORDER_CHANGED_EVENT, reloadVisibility);
    window.addEventListener(STALE_ALERT_EXCLUDED_CHANGED_EVENT, reloadVisibility);
    return () => {
      window.removeEventListener(VISIBLE_DEVICES_CHANGED_EVENT, reloadVisibility);
      window.removeEventListener(CHART_COLORS_CHANGED_EVENT, reloadChartColors);
      window.removeEventListener(DISPLAY_ORDER_CHANGED_EVENT, reloadVisibility);
      window.removeEventListener(STALE_ALERT_EXCLUDED_CHANGED_EVENT, reloadVisibility);
    };
  }, [reloadUiSettings]);

  /**
   * 日別の集計を取り直す。単価を変えたとき（金額はサーバー側で掛けている）と、
   * KEPCOのCSVを取り込んだとき（日別の「その他」が変わる・#319）に呼ぶ。
   */
  const refreshEnergyBreakdown = useCallback(async () => {
    try {
      const breakdown = await fetchEnergyBreakdown();
      setEnergyBreakdown(breakdown);
      setEnergyError(false);
    } catch {
      setEnergyError(true);
    }
  }, []);

  const fetchData = useCallback(
    async (options?: { showChartLoading?: boolean; reloadHistory?: boolean }) => {
      const showChartLoading = options?.showChartLoading ?? false;
      const reloadHistory = options?.reloadHistory ?? false;
      setRefreshing(true);
      if (showChartLoading) setChartLoading(true);
      try {
        if (isOffline()) {
          const snapshot = await loadDashboardOfflineSnapshot();
          if (snapshot) {
            applyDashboardSnapshot(snapshot, "offline");
            return;
          }
        }

        const [
          data,
          sensorsStatus,
          garbage,
          energy,
          remote,
          bills,
          bambu,
          filamentData,
          islandItemList,
          outdoorList,
          outdoorWeathers,
        ] = await Promise.all([
          fetchDashboardData(airconLatest?.ac_id ?? 1, visibleSensorDeviceIds, devices),
          fetchSensorsStatus().catch(() => null),
          fetchGarbageSchedule().catch(() => null),
          fetchEnergyBreakdown().catch(() => null),
          fetchRemoteButtons().catch(() => null),
          fetchBillsSummary().catch(() => null),
          fetchBambuPrinter().catch(() => null),
          fetchFilament().catch(() => null),
          fetchIslandItems().catch(() => null),
          fetchOutdoorLocations().catch(() => null),
          fetchOutdoorLocationsWeather().catch(() => null),
        ]);
        setIsOfflineMode(false);
        setOfflineSnapshot(null);
        setIsCachedPreview(false);
        setLatestByDevice(data.latestByDevice);
        setDailyStatsByDevice(data.dailyStatsByDevice);
        setAirconLatest(data.airconLatest);
        setLatestLoadStatusByDevice(data.latestLoadStatusByDevice);
        setAirconLoadStatus(data.airconLoadStatus);
        if (sensorsStatus) {
          setSensorStatuses(sensorsStatus.devices);
          setStaleThresholdMinutes(sensorsStatus.threshold_minutes);
          setStaleAlertDismissed(false);
        }
        // 取得できなかったときは直前の内容を残したまま、エラー表示だけを出す
        if (garbage) setGarbageSchedule(garbage);
        setGarbageError(garbage == null);
        if (energy) setEnergyBreakdown(energy);
        setEnergyError(energy == null);
        if (remote) setRemoteButtons(remote);
        setRemoteError(remote == null);
        if (bills) setBillSummary(bills);
        setBillError(bills == null);
        if (bambu) setBambuPrinter(bambu);
        setBambuError(bambu == null);
        if (filamentData) setFilament(filamentData);
        if (islandItemList) setIslandItems(islandItemList);
        // 地点そのものは `/devices` からしか変わらないので、取れなかったときは前回を残す
        if (outdoorList) setOutdoorLocations(outdoorList);
        if (outdoorWeathers) {
          setOutdoorWeatherById(
            Object.fromEntries(outdoorWeathers.map((weather) => [weather.id, weather]))
          );
        }
        setOutdoorWeatherFailed(outdoorWeathers == null);
        if (reloadHistory) {
          await resetAndLoad();
        }
      } catch (err) {
        if (err instanceof AuthError) {
          setIsAuthenticated(false);
          return;
        }
        console.error(err);
        const snapshot = await loadDashboardOfflineSnapshot();
        if (snapshot) {
          applyDashboardSnapshot(snapshot, "offline");
        } else {
          setLatestLoadStatusByDevice((prev) => {
            const next = { ...prev };
            for (const deviceId of visibleSensorDeviceIds) {
              next[deviceId] = "error";
            }
            return next;
          });
          setAirconLoadStatus("error");
        }
      } finally {
        setDashboardDataLoaded(true);
        setRefreshing(false);
        if (showChartLoading) setChartLoading(false);
      }
    },
    [
      resetAndLoad,
      airconLatest?.ac_id,
      visibleSensorDeviceIds,
      devices,
      applyDashboardSnapshot,
      setIsAuthenticated,
    ]
  );

  useEffect(() => {
    // 前回のデータを出しているあいだは保存し直さない（古い値に「いま」の時刻が付くため）
    if (!isAuthenticated || showingCachedData || isOffline()) return;
    if (!historyData.length || Object.keys(latestByDevice).length === 0) return;

    const snapshot = buildDashboardOfflineSnapshot({
      sensorDeviceIds,
      airconAcId: activeAirconId,
      latestByDevice,
      dailyStatsByDevice,
      airconLatest,
      historyData,
      devices,
      airconUnits,
      outdoorLocation: primaryOutdoorLocation,
      outdoorLocations,
      outdoorWeathers: Object.values(outdoorWeatherById),
      // 起動直後に前回と同じ並び・同じカードで出すため（#735）
      uiSettings: {
        displayOrder,
        lifeCardOrder,
        islandAppliances,
        chartColors,
        hiddenDeviceKeys: [...hiddenDeviceKeys],
        staleAlertExcludedKeys: [...staleAlertExcludedKeys],
        lightThresholds,
      },
      life: {
        garbageSchedule,
        energyBreakdown,
        remoteButtons,
        billSummary,
        filament,
        islandItems,
        sensorStatuses,
        staleThresholdMinutes,
      },
    });

    if (!snapshot) return;
    void saveDashboardOfflineSnapshot(snapshot);
  }, [
    isAuthenticated,
    showingCachedData,
    displayOrder,
    lifeCardOrder,
    islandAppliances,
    chartColors,
    hiddenDeviceKeys,
    staleAlertExcludedKeys,
    lightThresholds,
    garbageSchedule,
    energyBreakdown,
    remoteButtons,
    billSummary,
    filament,
    islandItems,
    sensorStatuses,
    staleThresholdMinutes,
    sensorDeviceIds,
    activeAirconId,
    latestByDevice,
    dailyStatsByDevice,
    airconLatest,
    historyData,
    devices,
    airconUnits,
    primaryOutdoorLocation,
    outdoorLocations,
    outdoorWeatherById,
  ]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const handleOnline = () => {
      setIsOfflineMode(false);
      setOfflineSnapshot(null);
      void fetchData({ showChartLoading: true });
      void refreshLatest();
    };

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [isAuthenticated, fetchData, refreshLatest]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchData({ showChartLoading: true });
        void refreshLatest();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [isAuthenticated, fetchData, refreshLatest]);

  useEffect(() => {
    if (!isAuthenticated || !layoutReady) return;
    fetchData();
    const interval = setInterval(() => fetchData(), 30000);
    return () => clearInterval(interval);
  }, [isAuthenticated, layoutReady, fetchData]);

  useEffect(() => {
    // iOSアプリ（#526）でのAPNs通知（#527）。ログイン後、この画面が開いているあいだ
    // 端末のトークンをバックエンドの登録と同期し続ける（通知設定シートを開いていなくてもよい）
    if (!isAuthenticated) return;
    return initializeNativeNotifications();
  }, [isAuthenticated]);

  useEffect(() => {
    // ウィジェット・Apple Watch が、アプリを閉じている間も値を取るための読み取りトークン（#683）。
    // アプリが持っていなければ発行して渡す（持っていれば何もしない）
    if (!isAuthenticated) return;
    return initializeNativeDeviceToken();
  }, [isAuthenticated]);

  useEffect(() => {
    showingCachedRef.current = showingCachedData;
  }, [showingCachedData]);

  useEffect(() => {
    // iOSアプリが閉じている間に取っておいたセンサーの値（#735）を取りにいく。前回のデータを出している
    // あいだだけ、それより新しい値を重ねる（取り直しが終われば、その値が正）
    if (!isAuthenticated) return;
    const handleBackgroundSensors = (event: Event) => {
      const readings = parseNativeBackgroundSensors((event as CustomEvent).detail);
      backgroundSensorsRef.current = readings;
      if (!showingCachedRef.current || readings.length === 0) return;
      setLatestByDevice((prev) => overlayBackgroundSensors(prev, readings));
    };
    window.addEventListener(NATIVE_BACKGROUND_SENSORS_EVENT, handleBackgroundSensors);
    requestNativeBackgroundSensors();
    return () =>
      window.removeEventListener(NATIVE_BACKGROUND_SENSORS_EVENT, handleBackgroundSensors);
  }, [isAuthenticated]);

  const handleLogout = () => {
    setIsAuthenticated(false);
    void signOutThisApp();
  };

  const mergedDailyStatsByDevice = useMemo(
    () => applyDailyStatsInheritance(dailyStatsByDevice, sensorDeviceIds, devices),
    [dailyStatsByDevice, sensorDeviceIds, devices]
  );

  const maxDailyStatsDays = useMemo(() => {
    const dates = new Set<string>();
    for (const deviceId of [...sensorDeviceIds, AIRCON_CHART_DEVICE_ID]) {
      for (const day of mergedDailyStatsByDevice[deviceId] ?? []) {
        dates.add(String(day.date).slice(0, 10));
      }
    }
    return dates.size;
  }, [mergedDailyStatsByDevice, sensorDeviceIds]);

  const dailyStatsDeviceIds = useMemo(() => {
    const ids: number[] = [];
    for (const item of visibleDisplayOrder) {
      if (item.type === "device" && !isPredecessorDevice(item.deviceId, devices)) {
        ids.push(item.deviceId);
      } else if (
        item.type === "aircon" &&
        isAirconRoomVisible(hiddenDeviceKeys) &&
        (mergedDailyStatsByDevice[AIRCON_CHART_DEVICE_ID]?.length ?? 0) > 0
      ) {
        ids.push(AIRCON_CHART_DEVICE_ID);
      }
    }
    return ids;
  }, [visibleDisplayOrder, mergedDailyStatsByDevice, devices, hiddenDeviceKeys]);

  /**
   * 操作パネルでの送信が成功したとき、カードの表示も合わせる。
   *
   * **DBへ入るのはラズパイの取り込み待ち（5分ごと）。** それを待つと、操作した直後だけ
   * カードが古い状態を出し続けることになる。
   */
  const handleAirconControlApplied = useCallback((next: AirconControlState) => {
    setAirconLatest((prev) => ({
      ...(prev ?? {}),
      ac_id: next.ac_id,
      name: next.name ?? prev?.name,
      power: next.power,
      mode: next.mode,
      target_temperature: next.target_temperature ?? undefined,
      room_temperature: next.room_temperature ?? prev?.room_temperature,
      humidity: next.humidity ?? prev?.humidity,
      fan_speed: next.fan_speed,
      fan_swing: next.fan_swing,
    }));
    setAirconLoadStatus("ok");
  }, []);

  const handleChartLineVisibleChange = (key: string, visible: boolean) => {
    setDefaultLineVisibility((prev) => {
      const next = { ...prev, [key]: visible };
      saveChartLineVisibility(next);
      return next;
    });
  };

  const latestForDailyStats = useMemo(() => {
    const merged = { ...latestByDevice };
    if (airconLatest?.room_temperature != null) {
      merged[AIRCON_CHART_DEVICE_ID] = {
        device_id: AIRCON_CHART_DEVICE_ID,
        datetime: airconLatest.datetime,
        temperature: airconLatest.room_temperature,
      };
    }
    return merged;
  }, [latestByDevice, airconLatest]);

  const staleByDevice = useMemo(() => {
    const map = new Map<number, SensorDeviceStatus>();
    for (const status of sensorStatuses) {
      map.set(status.device_id, status);
    }
    return map;
  }, [sensorStatuses]);

  const monitoredStaleStatuses = useMemo(
    () => sensorStatuses.filter((s) => s.stale && !staleAlertExcludedKeys.has(`device:${s.device_id}`)),
    [sensorStatuses, staleAlertExcludedKeys]
  );

  const hasStaleSensors = monitoredStaleStatuses.length > 0;

  const staleDeviceNames = useMemo(
    () => monitoredStaleStatuses.map((s) => `${s.name}（ID:${s.device_id}）`),
    [monitoredStaleStatuses]
  );

  const formatStaleNote = (deviceId: number): string | undefined => {
    const status = staleByDevice.get(deviceId);
    if (!status?.stale) return undefined;
    if (!status.has_data) return "データ未受信";
    if (status.age_minutes != null) {
      return `約${Math.round(status.age_minutes)}分間データなし`;
    }
    return "データ未到達";
  };

  // iOSアプリのホーム画面ウィジェット（#537）へ渡す値。JWTは含めず、表示中の値だけを渡す
  const garbageHighlight = garbageSchedule ? buildGarbageHighlight(garbageSchedule) : null;
  // どのセンサーを出すかはウィジェットの「ウィジェットを編集」で選ぶ。選んでいないときは
  // 並び順で最初の受信中のセンサー（ID 1 固定だと、止めて隠したときに「—」になる。#560）
  const widgetSensors = useMemo(
    () =>
      buildWidgetSensors(
        visibleDisplayOrder,
        latestByDevice,
        (deviceId) =>
          devices.find((device) => device.id === deviceId)?.name ??
          deviceNames[deviceId] ??
          `デバイス ${deviceId}`,
        (deviceId) => staleByDevice.get(deviceId)?.stale ?? false
      ),
    [visibleDisplayOrder, latestByDevice, devices, deviceNames, staleByDevice]
  );
  const defaultWidgetSensor = pickDefaultWidgetSensor(widgetSensors);
  const garbageLabel = garbageHighlight
    ? garbageHighlight.day.categories.map((category) => category.name).join("、")
    : null;
  const garbageDaysUntil = garbageHighlight?.day.days_until ?? null;
  // 「ごみの日」ウィジェット用。値が変わらない限り同じ参照にして、無用な再送を避ける
  const garbageUpcoming = useMemo(
    () => (garbageSchedule ? buildWidgetGarbageDays(garbageSchedule) : []),
    [garbageSchedule]
  );
  const garbageCollectionTime = garbageSchedule?.collection_time ?? null;
  const { todayKwh, todayCostYen, yesterdayKwh, monthKwh, energyDate } = useMemo(
    () => buildWidgetEnergy(energyBreakdown),
    [energyBreakdown]
  );
  // **フックなので、下の認証ゲートの早期 return より前に置くこと**（後ろに置くと
  // ログイン判定の前後でフックの数が変わり、React #310 で画面ごと落ちる。#559）。
  // 無関係な再描画のたびにWidgetの再読み込み（WidgetKitの1日あたりの上限あり）が
  // 走らないよう、値の中身が変わったときだけ新しいオブジェクトを作る
  // （センサーの一覧は30秒ごとの取得で作り直されるため、同じ内容なら送らない判定は
  // `NativeWidgetSnapshotSync` が中身で行う）
  const widgetRemoteButtons = useMemo(() => buildWidgetRemoteButtons(remoteButtons), [remoteButtons]);
  const widgetAircons = useMemo(
    () => buildWidgetAircons(airconUnits, airconLatest, airconControlEnabled && !showingCachedData),
    [airconUnits, airconLatest, airconControlEnabled, showingCachedData]
  );
  const widgetSnapshot: WidgetSnapshot = useMemo(
    () => ({
      defaultSensorId: defaultWidgetSensor?.id ?? null,
      sensors: widgetSensors,
      staleAfterMinutes: staleThresholdMinutes,
      garbageLabel,
      garbageDaysUntil,
      garbageUpcoming,
      garbageCollectionTime,
      todayKwh,
      todayCostYen,
      yesterdayKwh,
      monthKwh,
      energyDate,
      remoteButtons: widgetRemoteButtons,
      aircons: widgetAircons,
    }),
    [
      defaultWidgetSensor,
      widgetSensors,
      staleThresholdMinutes,
      garbageLabel,
      garbageDaysUntil,
      garbageUpcoming,
      garbageCollectionTime,
      todayKwh,
      todayCostYen,
      yesterdayKwh,
      monthKwh,
      energyDate,
      widgetRemoteButtons,
      widgetAircons,
    ]
  );

  // ログイン状態が確定するまでと、確定後の初期読み込みが終わるまでは読み込み画面（#250）
  const authGate = resolveAuthGate(isAuthenticated, layoutReady);
  if (authGate === "loading") {
    return <AppLoadingScreen />;
  }
  if (authGate === "login") {
    return <LoginScreen />;
  }

  const getDeviceInfo = (deviceId: number): DeviceInfo =>
    devices.find((device) => device.id === deviceId) ?? {
      id: deviceId,
      name: deviceNames[deviceId] ?? `デバイス ${deviceId}`,
    };

  const outdoorLatest = pickOutdoorLatestSource(latestByDevice);
  /**
   * カードに出す地点ごとの天気（#321）。一括取得がまだ終わっていない・オフラインの
   * ときだけ、基準地点は `/api/latest` に混ざっている値で埋める。
   */
  const resolveOutdoorWeather = (
    location: OutdoorLocationEntry
  ): OutdoorLocationWeather | null =>
    outdoorWeatherById[location.id] ??
    (location.id === primaryOutdoorLocation?.id
      ? outdoorLocationWeatherFromLatest(location, outdoorLatest)
      : null);
  const airconTitle = airconChartTitle;
  /**
   * 「電気の操作」カードからも同じ操作パネルを開けるようにする（#268）。
   *
   * センサーのエアコンカードと同じ条件で出す。操作できないバックエンド
   * （ログイン情報が未設定）とオフラインでは入口ごと出さない。
   */
  const remoteAircon: RemoteAirconEntry | null =
    airconControlEnabled && !showingCachedData
      ? {
          title: airconTitle,
          // 「ダッシュボードに表示（設定温度）」を切っているときは状態も出さない。
          // エアコンカードのバッジと同じ出し分けにする（#226）
          status: isAirconTargetVisible(hiddenDeviceKeys)
            ? buildAirconStatusPill(airconLatest)
            : null,
          onOpen: () => setAirconControlOpen(true),
        }
      : null;
  // 島の下に出す数値。同じ部屋を「いまの環境」の一覧に重ねない（#944）
  const islandReadings = pickIslandReadings(
    visibleDisplayOrder.flatMap((item) =>
      item.type === "device" && !isPredecessorDevice(item.deviceId, devices)
        ? [
            {
              id: item.deviceId,
              name: getDeviceInfo(item.deviceId).name,
              latest: latestByDevice[item.deviceId],
              // オフラインの値はいまの部屋とは限らないので、シオの様子の根拠にしない
              stale: isOfflineMode || (staleByDevice.get(item.deviceId)?.stale ?? false),
            },
          ]
        : []
    )
  );
  const islandSensorId = islandReadings?.main.id ?? null;
  // データが届いていないときは、最後の照度を「いまの照明」として出さない（#258）
  const resolveLightStatus = (deviceId: number) =>
    staleByDevice.get(deviceId)?.stale
      ? null
      : resolveDeviceLightStatus(latestByDevice[deviceId], lightThresholds, deviceId);
  const openDevicePanel = (deviceId: number) => {
    setDevicePanelId(deviceId);
    setDevicePanelOpen(true);
  };
  const roomRows = visibleDisplayOrder.filter(
    (item) => item.type !== "device" || item.deviceId !== islandSensorId
  );
  const offlineCachedAt = offlineSnapshot?.dataLatestAt
    ? new Date(offlineSnapshot.dataLatestAt).toLocaleString("ja-JP", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="w-full pb-10">
      {/*
        前回のデータを出しているあいだはウィジェットへ送らない（#735）。ウィジェットが自分で取った
        新しい値（#683）を、古い値で上書きしてしまうため
      */}
      {!showingCachedData && <NativeWidgetSnapshotSync snapshot={widgetSnapshot} />}
      {/*
        左はシオの顔とアプリ名、右は データを取り直す・部屋のようす・アプリ全体の設定（#944）。
        更新時刻は島の下の数値のそばに出す。フッターは設定シートへ畳んだ（#277）。

        **帯は画面の端まで伸ばし、中身だけ本文と同じ最大幅**に揃える（#457）。帯の色は本文の
        背景（`--background`）と同じ（`globals.css` の `--header-band`。#483）。

        スクロールしても常に見える固定表示にする（#488）。**画面の上端（y=0）から始まる
        `position: fixed` の1枚にし、iOSの安全領域（ステータスバーの裏）も `padding-top` で
        ヘッダー自身が塗る**（#513）。iOS 26以降のPWAは、上端に接した不透明な固定ヘッダーが
        無いとステータスバーの下へ約40ptのぼかしを重ね、それがヘッダーの上半分まで届いて
        ロゴやアイコンがぼけていた。以前は安全領域の帯（`app/layout.tsx`・#478/#482）と
        ヘッダー（安全領域の下から始まる `sticky`）が別要素で、どちらも「上端に接した固定
        ヘッダー」にならなかった。fixed で流れから外れるぶん、直後に同じ高さの余白を置く
        （安全領域ぶんは layout.tsx の外側の `padding-top` がすでに取っている）。
        `z-[45]`は安全領域の帯と #482 の要素（どちらも z-40）より上、ボトムシート系モーダルの
        暗幕（z-50）より下。ダッシュボードでは上端の最前面をこのヘッダーにして、iOS が上端で
        拾う要素を確実にこれにする（帯の下に置くと、#478/#482 と同じ判定のままになり得る）。

        iOS 27ではこの固定ヘッダー自体があってもステータスバー下のぼかしが消えないため（#521）、
        `--pwa-header-safe-gap`（globals.css・PWA standalone限定）ぶんだけ中身の開始位置を
        安全領域よりさらに下げ、ロゴ・アイコンがぼかしの範囲に重ならないようにする。ヘッダーの
        `padding-top`にではなく、`useElementHeight`が実測しているこの内側の div の
        `padding-top` に足すことで、直後の余白（`headerBarHeight`）が自動で追従する
        （ヘッダー側に足すと、実測されない差分だけ本文の先頭が隠れる）。
      */}
      <header className="fixed inset-x-0 top-0 z-[45] border-b border-header-band-border bg-header-band pt-[env(safe-area-inset-top)]">
        <div
          ref={headerBarRef}
          className="mx-auto w-full max-w-[480px] px-5 pt-[calc(0.625rem+var(--pwa-header-safe-gap))] pb-2.5 md:max-w-none md:px-8 lg:max-w-[1280px]"
        >
          <div className="flex items-center justify-between gap-3 px-0.5">
            <h1 className="flex shrink-0 items-center gap-2.5">
              <ShioMark className="size-9" />
              <span className="pixel-num text-[21px]">kurashio</span>
            </h1>
            <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isOfflineMode) return;
                    fetchData({ showChartLoading: true });
                    void refreshLatest();
                  }}
                  disabled={isOfflineMode}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="データを更新"
                  title="データを更新"
                >
                  <RefreshCw
                    className={`size-[18px] ${refreshing ? "animate-spin" : ""}`}
                    strokeWidth={1.75}
                  />
                </button>
                {/*
                  部屋のようす（#399）。3Dは縦に大きく取りたいので、ダッシュボードの
                  カードにはせず独立した画面にしてある。設定の歯車と並ぶが、こちらは
                  設定ではなく別の見かたへの入口なので `SettingsIconButton` は使わない。
                */}
                <Link
                  href="/room"
                  aria-label="部屋のようす"
                  title="部屋のようす"
                  className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <Box className="size-[18px]" strokeWidth={1.75} />
                </Link>
                <SettingsIconButton
                  label="設定"
                  tone="header"
                  onClick={() => setAppSettingsOpen(true)}
                />
            </div>
          </div>
        </div>
      </header>
      {/*
        fixed のヘッダーと同じ高さ（安全領域と下線を除いた中身＋下線1px）。測れるまでは
        1段の高さ（py-2.5＋シオの顔 size-9）で埋めておき、JS が
        走ったあとの本文の飛びを小さくする
      */}
      <div
        aria-hidden="true"
        className="h-[57px]"
        style={headerBarHeight === null ? undefined : { height: headerBarHeight + 1 }}
      />

      {/* 島はスマホでは画面の幅いっぱい。広い画面では本文と同じ幅に収め、数値を右に並べる（#944） */}
      <div className="mx-auto w-full lg:max-w-[1280px] lg:px-8 lg:pt-1">
        <IslandHero
          readings={islandReadings}
          loaded={dashboardDataLoaded}
          source={{
            // 前回のデータは「いま」ではないので、日付で照らせるゴミの日のほかは渡さない
            energy: showingCachedData ? null : energyBreakdown,
            weather:
              showingCachedData || !primaryOutdoorLocation
                ? null
                : resolveOutdoorWeather(primaryOutdoorLocation),
            aircon: showingCachedData ? null : airconLatest,
            garbage: garbageSchedule,
            appliances: islandAppliances,
          }}
          items={islandItems ?? undefined}
          onOpenSettings={showingCachedData ? undefined : () => setIslandSettingsOpen(true)}
          lightStatus={islandSensorId == null ? null : resolveLightStatus(islandSensorId)}
          statusNote={islandSensorId == null ? undefined : formatStaleNote(islandSensorId)}
          onOpenSensor={openDevicePanel}
        />
      </div>

      {/* 島の下は本文の幅・余白（バナーもここから並ぶ） */}
      <div className="mx-auto w-full max-w-[480px] space-y-6 px-5 pt-5 md:max-w-none md:px-8 lg:max-w-[1280px]">
        {isOfflineMode && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-100">
            オフライン表示中
            {offlineCachedAt ? `（${offlineCachedAt} 時点・直近24時間）` : "（直近24時間）"}
          </div>
        )}
        {hasStaleSensors && !showingCachedData && !staleAlertDismissed && (
          <div className="relative rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 pr-10 text-sm text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-100">
            <p>
              センサーからのデータがしばらく届いていません（{staleDeviceNames.join("、")}）。通知設定からプッシュ通知を有効にできます。
            </p>
            <button
              onClick={() => setStaleAlertDismissed(true)}
              className="absolute right-2 top-2 rounded p-1 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
              aria-label="通知を閉じる"
            >
              ✕
            </button>
          </div>
        )}
        {/* スマホは「いまの環境」→「暮らし」の縦並び。PCは左に部屋の一覧、右に暮らし（#944） */}
        <div className="space-y-7 lg:grid lg:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)] lg:items-start lg:gap-8 lg:space-y-0">
          <section>
            <div className="section-head">
              <h2 className="section-title">{DASHBOARD_SECTION_LABELS.sensors}</h2>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTrendPanelOpen(true)}
                  className="flex min-h-9 items-center gap-1 px-2 text-[13px] font-bold text-primary transition-colors hover:bg-accent"
                >
                  <LineChart className="size-4" strokeWidth={1.75} />
                  推移を見る
                </button>
                <SettingsIconButton label="表示設定" href="/devices" />
              </div>
            </div>
            <div className="flex flex-col">
              {roomRows.map((item) => {
                if (item.type === "device") {
                  const deviceId = item.deviceId;
                  const device = getDeviceInfo(deviceId);
                  const accentColor = getDeviceChartColor(chartColors, deviceId);
                  const indoorReadings = buildIndoorReadings(latestByDevice[deviceId]);
                  const lightStatus = resolveLightStatus(deviceId);
                  return (
                    <RoomRow
                      key={`device-${deviceId}`}
                      title={device.name}
                      accentColor={accentColor}
                      onClick={() => openDevicePanel(deviceId)}
                      readings={pickCardReadings(indoorReadings)}
                      co2={buildCo2CardRow(
                        latestByDevice[deviceId],
                        pickCardReadings(indoorReadings)
                      )}
                      metricsState={resolveMetricsDisplayState(
                        indoorReadings,
                        latestLoadStatusByDevice[deviceId],
                        dashboardDataLoaded
                      )}
                      statusNote={formatStaleNote(deviceId)}
                      badge={
                        lightStatus ? <LightStatusBadge result={lightStatus} /> : undefined
                      }
                    />
                  );
                }

                // 屋外は登録した地点のぶんだけカードが並ぶ（#321）。
                // 地点を持たない項目は、まだ一覧を読めていない場面の基準地点1枚ぶん
                if (item.type === "outdoor") {
                  const locationId = item.locationId ?? primaryOutdoorLocation?.id ?? null;
                  const location =
                    outdoorLocations.find((loc) => loc.id === locationId) ??
                    primaryOutdoorLocation;
                  const outdoorWeather = location ? resolveOutdoorWeather(location) : null;
                  const outdoorReadings = buildOutdoorLocationReadings(outdoorWeather);
                  return (
                    <RoomRow
                      key={orderItemKey(item)}
                      title={formatOutdoorApiLabel(location?.name)}
                      titleIcon={
                        <WeatherIcon
                          icon={outdoorWeather?.weather_icon}
                          className="size-4 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                        />
                      }
                      readings={pickCardReadings(outdoorReadings)}
                      metricsState={resolveMetricsDisplayState(
                        outdoorReadings,
                        resolveOutdoorLocationLoadStatus(
                          outdoorWeather,
                          outdoorWeatherFailed
                        ),
                        dashboardDataLoaded
                      )}
                      badge={
                        outdoorWeather?.weather_label ? (
                          <span className="inline-flex w-fit items-center rounded-full bg-muted px-2.5 py-0.5 text-[11.5px] font-bold text-muted-foreground">
                            {outdoorWeather.weather_label}
                          </span>
                        ) : undefined
                      }
                      onClick={() => {
                        setOutdoorPanelLocationId(location?.id ?? null);
                        setOutdoorPanelOpen(true);
                      }}
                    />
                  );
                }

                // 室温だけをカードに出す。運転モードと設定温度はバッジが持っており、
                // 計測値にも同じ文字列を並べると同じことを2回言うことになる（#226）
                const airconReadings = isAirconRoomVisible(hiddenDeviceKeys)
                  ? buildAirconReadings(airconLatest?.room_temperature)
                  : [];
                const airconPill = buildAirconStatusPill(airconLatest);
                // 運転モードと設定温度はバッジ1つが受け持つため、`/devices` の
                // 「ダッシュボードに表示（設定温度）」はバッジの出し分けで引き継ぐ（#226）
                const airconBadge = !isAirconTargetVisible(hiddenDeviceKeys)
                  ? null
                  : airconPill.color ? (
                      <span
                        className="inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold"
                        style={{
                          color: airconPill.color,
                          backgroundColor: `${airconPill.color}24`,
                        }}
                      >
                        <span className="size-1.5 rounded-full bg-current" aria-hidden />
                        {airconPill.label}
                      </span>
                    ) : airconLatest ? (
                      <span className="inline-flex w-fit items-center rounded-full bg-muted px-2.5 py-0.5 text-[11.5px] font-bold text-muted-foreground">
                        {airconPill.label}
                      </span>
                    ) : null;
                const airconState = resolveMetricsDisplayState(
                  airconReadings,
                  airconLoadStatus,
                  dashboardDataLoaded
                );
                return (
                  <RoomRow
                    key="aircon"
                    title={airconTitle}
                    accentColor={getDeviceChartColor(chartColors, AIRCON_CHART_DEVICE_ID)}
                    badge={airconBadge}
                    onClick={() => setAirconDetailOpen(true)}
                    readings={airconReadings}
                    // 室温を非表示にしていても、運転状態のバッジが出ているなら
                    // 「データがありません」とは言わない
                    metricsState={
                      airconState !== "ready" && airconBadge != null
                        ? "ready"
                        : airconState
                    }
                  />
                );
              })}
            </div>
          </section>

          {/*
            カードを全部隠していても節ごと消さない（#283）。見出しと設定アイコンが
            残っていないと、隠したあとで戻す入口が画面から無くなる。
          */}
          <section>
            <div className="section-head">
              <h2 className="section-title">{DASHBOARD_SECTION_LABELS.life}</h2>
              <SettingsIconButton
                label="暮らしの設定"
                onClick={() => setLifeSettingsOpen(true)}
              />
            </div>
            {visibleLifeCards.length > 0 ? (
              <div className="mt-3.5 flex flex-col gap-3.5 md:grid md:grid-cols-2 md:items-start">
                {visibleLifeCards.map((card) => {
                  if (card.key === REMOTE_CARD_KEY) {
                    return (
                      <RemoteCard
                        key={card.key}
                        buttons={remoteButtons}
                        loading={!dashboardDataLoaded && remoteButtons == null}
                        error={remoteError && remoteButtons == null}
                        aircon={remoteAircon}
                      />
                    );
                  }
                  if (card.key === GARBAGE_CARD_KEY) {
                    return (
                      <GarbageCard
                        key={card.key}
                        schedule={garbageSchedule}
                        loading={!dashboardDataLoaded && garbageSchedule == null}
                        error={garbageError && garbageSchedule == null}
                      />
                    );
                  }
                  if (card.key === ENERGY_CARD_KEY) {
                    return (
                      <PowerCard
                        key={card.key}
                        breakdown={energyBreakdown}
                        loading={!dashboardDataLoaded && energyBreakdown == null}
                        error={energyError && energyBreakdown == null}
                        onOpenDetail={() => setEnergyPanelOpen(true)}
                      />
                    );
                  }
                  if (card.key === BILL_CARD_KEY) {
                    return (
                      <BillCard
                        key={card.key}
                        summary={billSummary}
                        loading={!dashboardDataLoaded && billSummary == null}
                        error={billError && billSummary == null}
                        onOpenDetail={() => setBillPanelOpen(true)}
                      />
                    );
                  }
                  if (card.key === PRINTER_CARD_KEY) {
                    return (
                      <PrinterCard
                        key={card.key}
                        printer={bambuPrinter}
                        loading={!dashboardDataLoaded && bambuPrinter == null}
                        error={bambuError && bambuPrinter == null}
                        filament={filament}
                        onOpenFilament={() => setFilamentOpen(true)}
                        onAcknowledged={setBambuPrinter}
                      />
                    );
                  }
                  return null;
                })}
              </div>
            ) : (
              <p className="mt-3.5 border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                表示するカードがありません。右の設定から戻せます。
              </p>
            )}
          </section>

          {comingSoonVisible && COMING_SOON_CARDS.length > 0 && (
            <section className="lg:col-span-2">
              <div className="mb-3 px-0.5">
                <h2 className="section-title text-muted-foreground">
                  {DASHBOARD_SECTION_LABELS.comingSoon}
                </h2>
              </div>
              <div className="flex flex-col gap-2.5 md:grid md:grid-cols-2 md:items-start">
                {COMING_SOON_CARDS.map((card) => (
                  <ComingSoonCard key={card.key} card={card} />
                ))}
              </div>
            </section>
          )}
        </div>

        {/*
          再読み込み・ログアウト・更新履歴はヘッダーの設定シートへ移した（#277）。
          末尾に残すのは、いま動いているのがどのビルドかを見分けるための一行だけ。
        */}
        <p className="pt-2 text-center text-[11.5px] text-muted-foreground/70">
          kurashio v{APP_VERSION}
        </p>
      </div>

      <IslandSettingsSheet
        open={islandSettingsOpen}
        sources={pickRenamableEnergySources(energyBreakdown?.sources ?? [])}
        value={islandAppliances}
        onChange={handleIslandAppliancesChange}
        onClose={() => setIslandSettingsOpen(false)}
        items={islandItems}
        onItemVisibilityChange={(id, onIsland) =>
          applyIslandItemChange(setIslandItemOnIsland(id, onIsland))
        }
        onItemDelete={(id) => applyIslandItemChange(deleteIslandItem(id))}
      />
      <LifeSettingsSheet
        open={lifeSettingsOpen}
        order={lifeCardOrder}
        hiddenKeys={hiddenDeviceKeys}
        remoteSummary={remoteButtonSummary}
        onClose={() => setLifeSettingsOpen(false)}
        onOrderChange={handleLifeCardOrderChange}
        onVisibilityChange={handleLifeCardVisibilityChange}
        onEditRemoteButtons={() => setRemoteSheetOpen(true)}
      />

      {/* 設定シートの上に重ねる。閉じると暮らしの設定へ戻る */}
      {remoteSheetOpen ? (
        <RemoteButtonSettingsSheet
          onClose={() => setRemoteSheetOpen(false)}
          buttons={remoteButtons}
          onSave={handleRemoteConfigSave}
        />
      ) : null}

      <AppSettingsSheet
        open={appSettingsOpen}
        onClose={() => setAppSettingsOpen(false)}
        onReload={() => window.location.reload()}
        onLogout={() => {
          setAppSettingsOpen(false);
          handleLogout();
        }}
        onOpenVersionHistory={() => {
          setAppSettingsOpen(false);
          setVersionHistoryOpen(true);
        }}
        onOpenNotificationSettings={() => {
          setAppSettingsOpen(false);
          setNotificationSettingsOpen(true);
        }}
      />

      {/* 設定シートの上に重ねる。閉じると設定へ戻る */}
      {notificationSettingsOpen ? (
        <NotificationSettingsSheet
          open={notificationSettingsOpen}
          onClose={() => setNotificationSettingsOpen(false)}
        />
      ) : null}

      <TrendPanel
        open={trendPanelOpen}
        onClose={() => setTrendPanelOpen(false)}
        historyData={historyData}
        chartDeviceIds={chartDeviceIds}
        deviceNames={deviceNames}
        chartMetric={chartMetric}
        onChartMetricChange={setChartMetric}
        viewRange={viewRange}
        onViewRangeChange={setViewRange}
        chartLoading={chartLoading}
        historyLoading={historyLoading || loadingRange}
        awaitingLatest={awaitingLatest}
        historyEpoch={historyEpoch}
        noMoreOlderData={noMoreOlderData}
        onVisibleDomainChange={ensureVisibleRangeLoaded}
        airconTargetDeviceId={AIRCON_CHART_DEVICE_ID}
        outdoorLocationName={primaryOutdoorLocation?.name}
        outdoorPrimaryLocationId={primaryOutdoorLocation?.id}
        legendOrder={visibleDisplayOrder}
        chartColors={chartColors}
        lineVisibility={effectiveLineVisibility}
        onLineVisibilityChange={handleChartLineVisibleChange}
        dailyStatsByDevice={mergedDailyStatsByDevice}
        dailyStatsDeviceIds={dailyStatsDeviceIds}
        latestByDevice={latestForDailyStats}
        dailyLimit={dailyLimit}
        onLoadMoreDailyStats={() =>
          setDailyLimit((prev) => Math.min(prev + 7, maxDailyStatsDays))
        }
      />

      <DeviceDetailPanel
        open={devicePanelOpen}
        deviceId={devicePanelId}
        locationName={getLocationName(devicePanelId, devices, deviceNames)}
        latest={latestByDevice[devicePanelId] ?? null}
        lightThreshold={getLightThreshold(lightThresholds, devicePanelId)}
        chartColors={chartColors}
        lineVisibility={effectiveLineVisibility}
        devices={devices}
        isOfflineMode={isOfflineMode}
        offlineHistory={offlineSnapshot?.historyData ?? null}
        offlineCacheKey={offlineSnapshot?.cachedAt ?? null}
        onLineVisibilityChange={handleChartLineVisibleChange}
        onClose={() => setDevicePanelOpen(false)}
        onChanged={() => fetchData({ reloadHistory: true })}
      />

      {outdoorPanelOpen && (
        <OutdoorDetailPanel
          open={outdoorPanelOpen}
          initialLocationId={outdoorPanelLocationId}
          locationName={
            outdoorLocations.find((loc) => loc.id === outdoorPanelLocationId)?.name ??
            primaryOutdoorLocation?.name
          }
          latest={outdoorLatest}
          chartColors={chartColors}
          lineVisibility={defaultLineVisibility}
          isOfflineMode={isOfflineMode}
          offlineHistory={offlineSnapshot?.historyData ?? null}
          offlineCacheKey={offlineSnapshot?.cachedAt ?? null}
          onLineVisibilityChange={handleChartLineVisibleChange}
          onClose={() => setOutdoorPanelOpen(false)}
        />
      )}

      {energyPanelOpen && (
        <PowerDetailPanel
          open={energyPanelOpen}
          breakdown={energyBreakdown}
          onClose={() => setEnergyPanelOpen(false)}
          onUnitPriceSaved={() => {
            void refreshEnergyBreakdown();
          }}
          onKepcoImported={() => {
            void refreshEnergyBreakdown();
          }}
          onSourceNamesSaved={() => {
            void refreshEnergyBreakdown();
          }}
          onSourceLinksChanged={() => {
            void refreshEnergyBreakdown();
            void reloadUiSettings();
          }}
        />
      )}

      {billPanelOpen && (
        <BillDetailPanel
          open={billPanelOpen}
          summary={billSummary}
          onClose={() => setBillPanelOpen(false)}
          onSaved={() => {
            void fetchBillsSummary()
              .then((next) => setBillSummary(next))
              .catch(() => {});
          }}
        />
      )}

      {filamentOpen && filament && (
        <FilamentSheet
          payload={filament}
          suggestedNote={
            bambuPrinter?.printer?.state === "finished"
              ? (bambuPrinter.printer.job.name ?? null)
              : null
          }
          onChange={setFilament}
          onClose={() => setFilamentOpen(false)}
        />
      )}

      {airconDetailOpen && (
        <AirconDetailPanel
          open={airconDetailOpen}
          title={airconTitle}
          acId={activeAirconId}
          latest={airconLatest}
          controllable={airconControlEnabled && !showingCachedData}
          chartColors={chartColors}
          lineVisibility={defaultLineVisibility}
          isOfflineMode={isOfflineMode}
          offlineHistory={offlineSnapshot?.historyData ?? null}
          offlineCacheKey={offlineSnapshot?.cachedAt ?? null}
          onLineVisibilityChange={handleChartLineVisibleChange}
          onClose={() => setAirconDetailOpen(false)}
          onOpenControl={() => {
            setAirconDetailOpen(false);
            setAirconControlOpen(true);
          }}
        />
      )}

      {airconControlOpen && (
        <AirconControlPanel
          acId={activeAirconId}
          title={airconTitle}
          onClose={() => setAirconControlOpen(false)}
          onApplied={handleAirconControlApplied}
        />
      )}

      <VersionHistoryDialog
        open={versionHistoryOpen}
        onClose={() => setVersionHistoryOpen(false)}
      />
    </div>
  );
}
