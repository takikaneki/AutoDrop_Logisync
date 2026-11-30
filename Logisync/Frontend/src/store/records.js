import { createStore } from "./createStore.js";
import { parcels, sellers, riders, reportHistory } from "../data/records.js";

try {
  localStorage.removeItem("pt-parcels");
} catch {
  /* ignore */
}
const parcelStore = createStore(parcels, "pt-parcels-v2");
export const useParcels = parcelStore.use;
export const getParcels = parcelStore.get;
export const assignRider = (id, rider) =>
  parcelStore.set((l) => l.map((p) => (p.id === id ? { ...p, rider } : p)));
export const updateParcelRecord = (idOrTxn, patch) =>
  parcelStore.set((l) =>
    l.map((p) => (String(p.id) === String(idOrTxn) ? { ...p, ...(typeof patch === "function" ? patch(p) : patch) } : p))
  );

const sellerStore = createStore(sellers);
export const useSellers = sellerStore.use;
export const setSellerStatus = (id, status) =>
  sellerStore.set((l) => l.map((s) => (s.id === id ? { ...s, status } : s)));

const riderStore = createStore(riders);
export const useRiders = riderStore.use;
export const setRiderStatus = (id, status) =>
  riderStore.set((l) => l.map((r) => (r.id === id ? { ...r, status } : r)));

const reportStore = createStore(reportHistory);
export const useReportHistory = reportStore.use;
export const addReport = (r) => reportStore.set((l) => [r, ...l]);
