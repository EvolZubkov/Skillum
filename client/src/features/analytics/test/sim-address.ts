/**
 * @module features/analytics/test/sim-address
 * @description Шаг П6 (PLAN_sim_trace_analytics.md, задачи 2 и 4): вид страницы вопроса-сценария в адресе — вкладка
 * (`simTab`), устройство (`device`), слой и состояние карты (`mapLayer`, `mapState`), фильтры и порядок списка
 * прогонов (`runOutcome`, `runAway`, `runTrace`, `runSort`, задача 5). Смена кладёт новый адрес в историю, «Назад»
 * возвращает прежний вид.
 */
import { useCallback } from "react";
import { useLocation, useSearch } from "wouter";

/** Параметр адреса: устройство разреза (П6-4). */
export const DEVICE_PARAM = "device";

/**
 * Параметр адреса страницы и его смена: смена кладёт новый адрес в историю, «Назад» возвращает прежний вид.
 *
 * @param name имя параметра
 * @returns значение (`""` — нет) и смена (`""` — убрать)
 */
export function useAddressParam(name: string): [string, (next: string) => void] {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const value = new URLSearchParams(search).get(name) ?? "";
  const set = useCallback((next: string) => {
    const params = new URLSearchParams(search);
    if (next === "") params.delete(name);
    else params.set(name, next);
    const query = params.toString();
    navigate(`${location}${query ? `?${query}` : ""}`, { state: typeof window === "undefined" ? null : window.history.state });
  }, [location, name, navigate, search]);
  return [value, set];
}

/**
 * Смена нескольких параметров адреса одним шагом истории: переход на другую вкладку сразу с её фильтром.
 *
 * @returns смена: имя — новое значение (`""` — убрать)
 */
export function useAddressPatch(): (patch: Record<string, string>) => void {
  const search = useSearch();
  const [location, navigate] = useLocation();
  return useCallback((patch: Record<string, string>) => {
    const params = new URLSearchParams(search);
    for (const [name, next] of Object.entries(patch)) {
      if (next === "") params.delete(name);
      else params.set(name, next);
    }
    const query = params.toString();
    navigate(`${location}${query ? `?${query}` : ""}`, { state: typeof window === "undefined" ? null : window.history.state });
  }, [location, navigate, search]);
}

/** Условия страницы с устройством разреза: `?a=b` + `device`. */
export function withDevice(search: string, device: string): string {
  if (device === "") return search;
  const params = new URLSearchParams(search);
  params.set(DEVICE_PARAM, device);
  return `?${params.toString()}`;
}

