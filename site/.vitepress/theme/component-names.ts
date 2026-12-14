// Single source of truth for globally registered Vue components.
// theme/index.ts registers these via enhanceApp, and
// plugins/escape-cpp-templates.ts skips C++-template escaping for them.
// When adding a new global component, add its name here only.
export const REGISTERED_COMPONENTS = [
  'ForgeHome',
  'TopicIndex',
  'ChapterNav',
  'ChapterLink',
  'RefLink',
  'ReferenceCard',
  'ReferenceItem',
] as const

export type RegisteredComponentName = (typeof REGISTERED_COMPONENTS)[number]
