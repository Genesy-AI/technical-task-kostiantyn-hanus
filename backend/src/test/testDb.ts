import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { PrismaClient } from '@prisma/client'

// A throwaway SQLite database with every migration applied, so tests never touch dev.db.
export const createTestDb = async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'enginy-test-'))
  const prisma = new PrismaClient({ datasourceUrl: `file:${path.join(directory, 'test.db')}` })

  const migrations = path.join(__dirname, '../../prisma/migrations')
  const folders = readdirSync(migrations, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  for (const { name } of folders.sort((a, b) => a.name.localeCompare(b.name))) {
    const sql = readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8')
    const statements = sql.replace(/\/\*[\s\S]*?\*\/|--.*$/gm, '').split(';')
    for (const statement of statements) {
      if (statement.trim()) await prisma.$executeRawUnsafe(statement)
    }
  }

  const cleanUp = async () => {
    await prisma.$disconnect()
    rmSync(directory, { recursive: true, force: true })
  }
  return { prisma, cleanUp }
}
