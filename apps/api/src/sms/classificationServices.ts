import { counterparty } from '../counterparty'
import prisma from './storage'
import type { Category, CategorySource, IdentifierType } from './storage'
import type { prismBatch } from '../prism'
import { dictionaryCategory, merchantCategory } from '../merchant-category'

export const extractIdentifier = (description: string) => {
  const identifier = description.match(/([a-zA-Z0-9._-]+@[a-zA-Z]+)/i)
  if (identifier) return identifier[1].toLowerCase()

  return description
    .toUpperCase()
    .replace(/^(UPI|NEFT|RTGS|IMPS|POS|ATM|EMI|SI|ACH|NACH)[\/\-\s]*/i, '')
    .replace(/\s+\d{6,}.*$/, '') // trailing reference numbers
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 3) // first 3 words — core merchant name
    .join(' ')
}

export const upiCategoryIdentifier = (upi: string): IdentifierType => {
  const isUPI = /^[a-zA-Z0-9._-]+@[a-zA-Z]+$/.test(upi)
  if (isUPI) {
    return /^\d{10}@/.test(upi) ? 'UPI_PERSON' : 'UPI_MERCHANT'
  }
  if (/^\d+$/.test(upi)) return 'REFERENCE'
  return 'MERCHANT_NAME'
}

export const classifyTransaction = async (
  userId: string,
  transactionId: string,
  description: string,
  narration = '',
  classify?: ReturnType<typeof prismBatch>,
) => {
  // A bare movement has no merchant evidence. Keep it in review.
  if (/^(?:debit|credit)$/i.test(description)) return
  const identifier = extractIdentifier(description)
  const identifierType = upiCategoryIdentifier(identifier)

  // priority 1 : personal history

  const personalHistory = await prisma.userCategoryHistory.findFirst({
    where: { identifier, userId },
  })
  const mapped = merchantCategory(description, narration)
  if (
    personalHistory &&
    (personalHistory.source === 'MANUAL' || (!mapped && personalHistory.source !== 'RULE'))
  ) {
    await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        category: personalHistory.category,
        categorySource: personalHistory.source,
        categoryConfidence: 1.0,
        needsReview: false,
        reviewReason: null,
      },
    })

    await prisma.userCategoryHistory.update({
      where: { id: personalHistory.id },
      data: { useCount: { increment: 1 } },
    })
    return
  }

  if (mapped) {
    const category = mapped === 'Bills' ? 'UTILITIES' : mapped.toUpperCase()
    await prisma.transaction.update({
      where: { id: transactionId },
      data: { category, categorySource: 'RULE', needsReview: false },
    })
    if (dictionaryCategory(description, narration))
      await upsertUserTable(userId, identifier, identifierType, category, 'RULE')
    return
  }

  // Skip model classification for personal/reference identifiers.
  if (identifierType === 'UPI_PERSON' || identifierType === 'REFERENCE') {
    await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        category: identifierType === 'UPI_PERSON' ? 'TRANSFER' : 'UNIDENTIFIED',
        needsReview: true,
        reviewReason:
          identifierType === 'UPI_PERSON' ? 'Clarification on transfer and reason' : 'UNIDENTIFIED',
      },
    })
    return
  }

  // New alerts already await review. Never promote a prediction to a mapping.
  if (identifierType !== 'MERCHANT_NAME') return
  const decision = await classify?.(description)
  if (!decision) return
  await prisma.transaction.update({
    where: { id: transactionId },
    data: {
      category: decision.category === 'Bills' ? 'UTILITIES' : decision.category.toUpperCase(),
      categorySource: 'AI',
      categoryConfidence: decision.confidence,
      needsReview: false,
      reviewReason: null,
    },
  })
}

//Helper

export const UserUpdateCategory = async (
  userId: string,
  category: Category,
  transactionId: string,
  ApplyToAll: boolean,
): Promise<{ updated: number }> => {
  const transaction = await prisma.transaction.findFirst({ where: { id: transactionId } })
  if (!transaction) {
    throw new Error('transaction does not exist!')
  }
  await prisma.transaction.update({
    where: { id: transactionId },
    data: {
      category,
      categorySource: 'MANUAL',
      categoryConfidence: 1,
      needsReview: false,
      reviewReason: null,
    },
  })
  const identifier = extractIdentifier(counterparty(transaction.description))
  const identifierCategory = upiCategoryIdentifier(identifier)

  await upsertUserTable(userId, identifier, identifierCategory, category, 'MANUAL')

  if (!ApplyToAll || !identifier) return { updated: 1 }
  const { count } = await BulkUpdate(userId, identifier, transactionId, category)
  return { updated: 1 + count }
}

export const BulkUpdate = async (
  userId: string,
  identifier: string,
  excludeTransactionId: string,
  newCategory: Category,
) => {
  const result = await prisma.transaction.updateMany({
    where: {
      userId,
      id: { not: excludeTransactionId },
      description: { contains: identifier, mode: 'insensitive' },
    },
    data: {
      category: newCategory,
      categorySource: 'MANUAL',
      categoryConfidence: 1,
      needsReview: false,
      reviewReason: null,
    },
  })

  console.log(`[Classification] Bulk updated ${result.count} transactions`)
  return result
}

const upsertUserTable = async (
  userId: string,
  identifier: string,
  identifierType: IdentifierType,
  category: Category,
  source: CategorySource,
) => {
  await prisma.userCategoryHistory.upsert({
    where: { userId_identifier: { userId, identifier } },
    create: { userId, identifier, identifierType, category, source, useCount: 1 },
    update: { category, source, useCount: { increment: 1 }, updatedAt: new Date() },
  })
}
