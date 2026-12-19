import { electricalMount } from "../lib/electrical.mjs";
import { observedElectrical } from "./as-built-electrical.mjs";
/** One current entry per project group; preserve sourcePlacement without drawing a second symbol. */
export function mergedElectrical(spec) {
  const actual = new Map(observedElectrical(spec).map((group) => [group.plannedId, group]));
  return (spec.electrical?.items ?? []).map((item) => {
    const observed = actual.get(item.id);
    if (observed) return observed;
    const usesSwitches = item.modules.filter((type) => type.startsWith("switch")).length;
    const kind = usesSwitches
      ? usesSwitches === item.modules.length
        ? "switch"
        : "mixed"
      : "outlet";
    return {
      id: item.id,
      plannedId: item.id,
      roomId: item.roomId,
      wallId: item.wallId,
      offset: item.offset,
      count: item.modules.length,
      kind,
      provenance: "plan",
      placement: "project",
      sourcePlacement: item.sourcePlacement,
      mount: electricalMount(spec, item),
    };
  });
}
