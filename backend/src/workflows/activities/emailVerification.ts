import { prisma } from '../../db'
import type { EmailVerificationStatus } from '../types'

export async function saveEmailVerificationStatus(leadId: number, status: EmailVerificationStatus): Promise<void> {
  await prisma.lead.update({
    where: { id: leadId },
    data: {
      emailVerificationStatus: status,
      // Only a definite answer changes the verified flag; FAILED keeps the previous value.
      ...(status === 'VERIFIED' || status === 'INVALID' ? { emailVerified: status === 'VERIFIED' } : {}),
    },
  })
}
