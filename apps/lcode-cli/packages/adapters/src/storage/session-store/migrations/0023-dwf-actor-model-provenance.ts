export const DWF_ACTOR_MODEL_PROVENANCE_MIGRATION_SQL = `
ALTER TABLE dwf_actor ADD COLUMN model_provenance text
  CHECK (
    model_provenance IS NULL OR (
      resolved_model IS NOT NULL AND model_provenance IN (
        'approvedActorOverride',
        'scriptActorModel',
        'runModel',
        'resumePin',
        'sessionInherited'
      )
    )
  );
`;
