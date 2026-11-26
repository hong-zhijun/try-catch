/** 拼接 className，忽略 false、null、undefined。 */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
