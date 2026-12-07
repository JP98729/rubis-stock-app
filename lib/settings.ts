import "server-only";
import { prisma } from "@/lib/prisma";

export const HEAD_OFFICE_EMAIL_KEY = "headOfficeEmail";
/** Already receives every stock count and stock control entry. */
export const PURE_EMAIL = "info@pure-nutritions.com";

export async function getHeadOfficeEmail(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: HEAD_OFFICE_EMAIL_KEY } }).catch(() => null);
  return row?.value || PURE_EMAIL;
}

/** Where to send the head office its own copy; null when Pure's email already covers it. */
export async function getHeadOfficeCopyEmail(): Promise<string | null> {
  const email = await getHeadOfficeEmail();
  return email.toLowerCase() === PURE_EMAIL ? null : email;
}
