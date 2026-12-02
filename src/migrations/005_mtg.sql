-- Phase 3: 專案管理 (projects, meetings, notes, todos)

CREATE TABLE IF NOT EXISTS projects (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(200) NOT NULL,
  owner         VARCHAR(100),
  designer      VARCHAR(100),
  status        VARCHAR(20) NOT NULL DEFAULT '進行中'
                CHECK (status IN ('進行中', '暫緩', '結案')),
  plan          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_links (
  id            SERIAL PRIMARY KEY,
  project_id    INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title         VARCHAR(200),
  url           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meetings (
  id            SERIAL PRIMARY KEY,
  date          DATE NOT NULL UNIQUE,
  time          VARCHAR(10)  NOT NULL DEFAULT '09:30',
  place         VARCHAR(100) NOT NULL DEFAULT '辦公室',
  topic         TEXT,
  attendees     JSONB NOT NULL DEFAULT '[]',
  held          BOOLEAN,
  cancel_reason TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS meeting_notes (
  meeting_id    INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  project_id    INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  content       TEXT NOT NULL DEFAULT '',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (meeting_id, project_id)
);

CREATE TABLE IF NOT EXISTS todos (
  id                  SERIAL PRIMARY KEY,
  project_id          INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  assignee            VARCHAR(100) NOT NULL DEFAULT '',
  text                TEXT NOT NULL,
  since               VARCHAR(20),
  done                BOOLEAN NOT NULL DEFAULT false,
  done_in_meeting_id  INT REFERENCES meetings(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
