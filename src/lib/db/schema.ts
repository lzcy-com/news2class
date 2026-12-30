export const baseline = `
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS news_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_zh TEXT NOT NULL,
      category TEXT NOT NULL,
      fetch_type TEXT NOT NULL DEFAULT 'rss',
      url TEXT NOT NULL,
      description_zh TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_fetched_at TEXT
    );

    CREATE TABLE IF NOT EXISTS raw_articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL,
      title TEXT NOT NULL,
      title_zh TEXT,
      url TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT 'general',
      published_at TEXT NOT NULL,
      summary TEXT,
      summary_zh TEXT,
      original_content TEXT,
      translated_content TEXT,
      image_url TEXT,
      keywords TEXT NOT NULL DEFAULT '[]',
      enriched INTEGER NOT NULL DEFAULT 0,
      fetched_at TEXT NOT NULL,
      FOREIGN KEY (source_id) REFERENCES news_sources(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_raw_articles_published ON raw_articles(published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_raw_articles_source ON raw_articles(source_id);
    CREATE INDEX IF NOT EXISTS idx_raw_articles_category ON raw_articles(category);

    CREATE TABLE IF NOT EXISTS reading_notes (
      article_id INTEGER PRIMARY KEY REFERENCES raw_articles(id) ON DELETE CASCADE,
      notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS article_keywords (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      keyword_en TEXT NOT NULL,
      keyword_zh TEXT NOT NULL,
      weight REAL NOT NULL DEFAULT 1.0,
      published_at TEXT NOT NULL,
      FOREIGN KEY (article_id) REFERENCES raw_articles(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_article_keywords_pub ON article_keywords(published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_article_keywords_en ON article_keywords(keyword_en);
    CREATE INDEX IF NOT EXISTS idx_article_keywords_zh ON article_keywords(keyword_zh);

    CREATE TABLE IF NOT EXISTS adapted_articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      raw_article_id INTEGER,
      source_name TEXT,
      source_url TEXT,
      grade_level TEXT NOT NULL,
      region_mode TEXT NOT NULL DEFAULT 'standard',
      title TEXT NOT NULL,
      title_zh TEXT NOT NULL,
      paragraphs TEXT NOT NULL DEFAULT '[]',
      readability_metrics TEXT NOT NULL DEFAULT '{}',
      is_starred INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (raw_article_id) REFERENCES raw_articles(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_adapted_created ON adapted_articles(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_adapted_grade ON adapted_articles(grade_level);

    CREATE TABLE IF NOT EXISTS article_photos(article_id INTEGER PRIMARY KEY REFERENCES raw_articles(id) ON DELETE CASCADE,photos TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS hidden_terms(article_id INTEGER NOT NULL REFERENCES raw_articles(id) ON DELETE CASCADE,term TEXT COLLATE NOCASE,PRIMARY KEY(article_id,term));
    CREATE TABLE IF NOT EXISTS selected_terms(article_id INTEGER NOT NULL REFERENCES raw_articles(id) ON DELETE CASCADE,term TEXT COLLATE NOCASE,kind TEXT NOT NULL,item TEXT NOT NULL,PRIMARY KEY(article_id,term));
    CREATE TABLE IF NOT EXISTS local_grade_v1(
      article_id INTEGER PRIMARY KEY REFERENCES raw_articles(id) ON DELETE CASCADE,
      grade TEXT NOT NULL, reason TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS paper_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL REFERENCES adapted_articles(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      saved TEXT NOT NULL,
      label TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS paper_article ON paper_versions(article_id, id);
  `;
