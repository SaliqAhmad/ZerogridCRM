export function createHoldSelection(onHold: (id: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let origin: { x: number; y: number } | undefined;
  let held: string | undefined;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    origin = undefined;
  };
  return {
    start(id: string, x: number, y: number) {
      cancel();
      held = undefined;
      origin = { x, y };
      timer = setTimeout(() => {
        held = id;
        onHold(id);
      }, 500);
    },
    move(x: number, y: number) {
      if (origin && Math.hypot(x - origin.x, y - origin.y) > 10) cancel();
    },
    cancel,
    consumeClick(id: string) {
      const suppress = held === id;
      held = undefined;
      return suppress;
    },
  };
}
