export interface TemplateVariable {
  name: string;
  defaultValue: string;
  raw: string;
}

const TEMPLATE_VAR_RE =
  /\{\{\s*([a-zA-Z0-9_\-\u4e00-\u9fa5][a-zA-Z0-9_.\-\u4e00-\u9fa5]*)(?::([^}]*))?\s*\}\}/g;

export function extractTemplateVars(command: string): TemplateVariable[] {
  const vars: TemplateVariable[] = [];
  const seen = new Set<string>();
  TEMPLATE_VAR_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TEMPLATE_VAR_RE.exec(command)) !== null) {
    const name = match[1].trim();
    const defaultValue = (match[2] ?? '').trim();
    if (!seen.has(name)) {
      seen.add(name);
      vars.push({ name, defaultValue, raw: match[0] });
    }
  }
  return vars;
}

export function resolveTemplateCommand(
  command: string,
  values: Record<string, string>
): string {
  return command.replace(TEMPLATE_VAR_RE, (_full, rawName: string, rawDef?: string) => {
    const name = rawName.trim();
    if (Object.prototype.hasOwnProperty.call(values, name)) {
      return values[name];
    }
    return (rawDef ?? '').trim();
  });
}
