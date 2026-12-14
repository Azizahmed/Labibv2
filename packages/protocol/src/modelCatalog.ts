/** Lightweight model-catalog projection used by WorkflowChat / ModelPicker. */
export interface CatalogModelEntry {
  slug: string;
  name: string;
  id?: string;
}

export function catalogProviderModels(
  _providerId: string,
  catalog: { models?: readonly { id?: string; slug?: string; name: string }[] } | undefined,
): CatalogModelEntry[] {
  return (catalog?.models ?? []).map((m) => ({ slug: m.slug ?? m.id ?? m.name, name: m.name, ...(m.id ? { id: m.id } : {}) }));
}
