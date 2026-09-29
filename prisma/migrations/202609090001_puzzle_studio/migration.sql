-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PuzzleSize" AS ENUM ('MINI', 'BIG');

-- CreateEnum
CREATE TYPE "PuzzleType" AS ENUM ('DAILY', 'CLASSIC', 'THEMED');

-- CreateTable
CREATE TABLE "Puzzle" (
    "id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "size" "PuzzleSize" NOT NULL,
    "date" TIMESTAMP(3),
    "type" "PuzzleType" NOT NULL,
    "theme" TEXT,
    "title" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Puzzle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PuzzleGroup" (
    "id" TEXT NOT NULL,
    "puzzleId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "groupIndex" INTEGER NOT NULL,
    "themeLabel" TEXT NOT NULL,
    "emojiHint" TEXT,
    "members" JSONB NOT NULL,
    "parentGroupId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PuzzleGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameResult" (
    "id" TEXT NOT NULL,
    "puzzleId" TEXT NOT NULL,
    "playerKey" TEXT,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timeSeconds" INTEGER NOT NULL,
    "mistakes" INTEGER NOT NULL DEFAULT 0,
    "hintsUsed" INTEGER NOT NULL DEFAULT 0,
    "moveCount" INTEGER NOT NULL DEFAULT 0,
    "isComplete" BOOLEAN NOT NULL DEFAULT true,
    "shareText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PuzzleAudit" (
    "id" TEXT NOT NULL,
    "puzzleId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PuzzleAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Puzzle_locale_size_type_isPublished_idx" ON "Puzzle"("locale", "size", "type", "isPublished");

-- CreateIndex
CREATE INDEX "Puzzle_date_idx" ON "Puzzle"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Puzzle_locale_size_date_type_key" ON "Puzzle"("locale", "size", "date", "type");

-- CreateIndex
CREATE INDEX "PuzzleGroup_puzzleId_level_idx" ON "PuzzleGroup"("puzzleId", "level");

-- CreateIndex
CREATE INDEX "PuzzleGroup_parentGroupId_idx" ON "PuzzleGroup"("parentGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "PuzzleGroup_puzzleId_level_groupIndex_key" ON "PuzzleGroup"("puzzleId", "level", "groupIndex");

-- CreateIndex
CREATE INDEX "GameResult_puzzleId_completedAt_idx" ON "GameResult"("puzzleId", "completedAt");

-- CreateIndex
CREATE INDEX "PuzzleAudit_puzzleId_createdAt_idx" ON "PuzzleAudit"("puzzleId", "createdAt");

-- AddForeignKey
ALTER TABLE "PuzzleGroup" ADD CONSTRAINT "PuzzleGroup_puzzleId_fkey" FOREIGN KEY ("puzzleId") REFERENCES "Puzzle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PuzzleGroup" ADD CONSTRAINT "PuzzleGroup_parentGroupId_fkey" FOREIGN KEY ("parentGroupId") REFERENCES "PuzzleGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameResult" ADD CONSTRAINT "GameResult_puzzleId_fkey" FOREIGN KEY ("puzzleId") REFERENCES "Puzzle"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


ALTER TABLE "Puzzle" ADD CONSTRAINT "Puzzle_version_positive" CHECK ("version" > 0);
ALTER TABLE "PuzzleAudit" ADD CONSTRAINT "PuzzleAudit_version_positive" CHECK ("version" > 0);
