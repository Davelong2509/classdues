export const ACCESS_CODE_SESSION_KEY = 'classdues:generated-access-code';

export type GeneratedAccessCode = {
  code: string;
  studentName: string;
  matric: string;
  action: string;
};

export type GeneratedAccessCodePayload = {
  codes: GeneratedAccessCode[];
  summary?: {
    imported: number;
    failed: number;
  };
};
