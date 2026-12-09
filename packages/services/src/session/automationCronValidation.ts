import { Cron } from "croner";
export function isValidCronExpr(cronExpr: string): boolean {
  try {
    new Cron(cronExpr);
    return true;
  } catch {
    return false;
  }
}
