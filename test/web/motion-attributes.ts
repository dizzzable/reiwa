// Minimal document attribute store for the non-DOM bootstrap parity tests.
export function motionAttributes() {
  const values = new Map<string, string>();
  return {
    setAttribute: (name: string, value: string) => values.set(name, value),
    removeAttribute: (name: string) => values.delete(name),
    getAttribute: (name: string) => values.get(name) ?? null,
  };
}
