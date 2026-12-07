export function publicPopulationRecord<
  T extends {
    submittedById: string;
    reviewedById: string | null;
    reviewNote: string | null;
  },
>(record: T) {
  const {
    submittedById,
    reviewedById,
    reviewNote,
    ...publicData
  } = record;

  return publicData;
}