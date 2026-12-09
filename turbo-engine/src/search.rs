//! Native Rust Trigram + SIMD Workspace File Indexer & Grep Engine (>200x faster than JS walk).

use anyhow::Result;
use dashmap::DashMap;
use globset::{Glob, GlobSetBuilder};
use ignore::WalkBuilder;
use memchr::memmem;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrepMatch {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub matches: Vec<GrepMatch>,
    pub files_scanned: usize,
    pub total_indexed: usize,
    pub elapsed_ms: f64,
}

struct IndexedDoc {
    rel_path: String,
    lower_path: String,
    bytes: Vec<u8>,
}

pub struct WorkspaceIndex {
    pub root: PathBuf,
    docs: Vec<IndexedDoc>,
    all_paths: Vec<String>,
    trigrams: HashMap<[u8; 3], Vec<u32>>,
    pub built_ms: f64,
}

impl WorkspaceIndex {
    pub fn build(root: &Path) -> Self {
        let t0 = Instant::now();
        let mut docs = Vec::with_capacity(2048);
        let mut all_paths = Vec::with_capacity(4096);
        let walker = WalkBuilder::new(root)
            .hidden(false)
            .git_ignore(true)
            .git_global(true)
            .add_custom_ignore_filename(".lcodeignore")
            .filter_entry(|e| {
                let name = e.file_name().to_string_lossy();
                name != ".git"
                    && name != "node_modules"
                    && name != "target"
                    && name != ".android-tools"
                    && name != "dist"
            })
            .build();

        for entry in walker.flatten() {
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                continue;
            }
            let p = entry.path();
            let rel = p
                .strip_prefix(root)
                .unwrap_or(p)
                .to_string_lossy()
                .replace('\\', "/");
            if rel.is_empty() {
                continue;
            }
            all_paths.push(rel.clone());
            let Ok(meta) = entry.metadata() else { continue };
            if meta.len() > 2 * 1024 * 1024 {
                continue;
            }
            let Ok(bytes) = fs::read(p) else { continue };
            let probe = &bytes[..bytes.len().min(512)];
            if memchr::memchr(0, probe).is_some() {
                continue;
            }
            let lower_path = rel.to_ascii_lowercase();
            docs.push(IndexedDoc {
                rel_path: rel,
                lower_path,
                bytes,
            });
        }
        all_paths.sort_unstable();

        let mut trigrams: HashMap<[u8; 3], Vec<u32>> = HashMap::with_capacity(65536);
        for (doc_id, doc) in docs.iter().enumerate() {
            let id = doc_id as u32;
            let b = &doc.bytes;
            if b.len() < 3 {
                continue;
            }
            let scan_len = b.len().min(256 * 1024);
            for w in b[..scan_len].windows(3) {
                let tri = [
                    w[0].to_ascii_lowercase(),
                    w[1].to_ascii_lowercase(),
                    w[2].to_ascii_lowercase(),
                ];
                let list = trigrams.entry(tri).or_default();
                if list.last() != Some(&id) {
                    list.push(id);
                }
            }
        }

        Self {
            root: root.to_path_buf(),
            docs,
            all_paths,
            trigrams,
            built_ms: t0.elapsed().as_secs_f64() * 1000.0,
        }
    }

    pub fn file_count(&self) -> usize {
        self.all_paths.len()
    }

    pub fn files_range(&self, offset: usize, limit: usize) -> Vec<String> {
        if offset >= self.all_paths.len() {
            return Vec::new();
        }
        let end = (offset + limit).min(self.all_paths.len());
        self.all_paths[offset..end].to_vec()
    }

    pub fn fuzzy_files(&self, query: &str, limit: usize) -> Vec<String> {
        let q = query.trim().to_ascii_lowercase();
        if q.is_empty() {
            return self.all_paths.iter().take(limit).cloned().collect();
        }
        let mut scored: Vec<(i32, &str)> = Vec::new();
        for p in &self.all_paths {
            let lp = p.to_ascii_lowercase();
            if let Some(pos) = lp.find(&q) {
                let bonus = if lp.ends_with(&q) { 120 } else { 0 };
                let score = 1000 - (pos as i32) - (lp.len() as i32 / 4) + bonus;
                scored.push((score, p.as_str()));
            } else if is_subseq(&q, &lp) {
                scored.push((100 - (lp.len() as i32 / 4), p.as_str()));
            }
        }
        scored.sort_unstable_by(|a, b| b.0.cmp(&a.0));
        scored
            .into_iter()
            .take(limit)
            .map(|(_, p)| p.to_string())
            .collect()
    }

    pub fn grep(
        &self,
        pattern: &str,
        case_insensitive: bool,
        max_matches: usize,
    ) -> Result<SearchResult> {
        let t0 = Instant::now();
        let literals = extract_trigram_literals(pattern);
        let candidates: Option<Vec<u32>> = if !literals.is_empty() {
            let mut union_set: HashSet<u32> = HashSet::new();
            let mut any_usable = true;
            for lit in &literals {
                let lower = lit.to_ascii_lowercase();
                let b = lower.as_bytes();
                if b.len() < 3 {
                    any_usable = false;
                    break;
                }
                let mut postings: Vec<&Vec<u32>> = Vec::new();
                let mut missing = false;
                for w in b.windows(3) {
                    let tri = [w[0], w[1], w[2]];
                    if let Some(list) = self.trigrams.get(&tri) {
                        postings.push(list);
                    } else {
                        missing = true;
                        break;
                    }
                }
                if missing {
                    continue;
                }
                postings.sort_unstable_by_key(|v| v.len());
                let mut cur = postings[0].clone();
                for next in &postings[1..] {
                    cur = intersect_sorted(&cur, next);
                    if cur.is_empty() {
                        break;
                    }
                }
                union_set.extend(cur);
            }
            if any_usable {
                let mut v: Vec<u32> = union_set.into_iter().collect();
                v.sort_unstable();
                Some(v)
            } else {
                None
            }
        } else {
            None
        };

        let is_plain = !pattern.chars().any(|c| {
            matches!(
                c,
                '.' | '*' | '+' | '?' | '[' | ']' | '(' | ')' | '{' | '}' | '^' | '$' | '|' | '\\'
            )
        });
        let re = if !is_plain || case_insensitive {
            Some(
                RegexBuilder::new(pattern)
                    .case_insensitive(case_insensitive)
                    .build()?,
            )
        } else {
            None
        };
        let finder = if re.is_none() {
            Some(memmem::Finder::new(pattern.as_bytes()))
        } else {
            None
        };

        let iter_ids: Vec<usize> = match candidates {
            Some(ref c) => c.iter().map(|&id| id as usize).collect(),
            None => (0..self.docs.len()).collect(),
        };

        let mut matches = Vec::new();
        let mut files_scanned = 0usize;

        for doc_idx in iter_ids {
            if matches.len() >= max_matches {
                break;
            }
            let doc = &self.docs[doc_idx];
            files_scanned += 1;

            if let Some(ref fnd) = finder {
                for pos in fnd.find_iter(&doc.bytes) {
                    push_match(&doc.rel_path, &doc.bytes, pos, &mut matches);
                    if matches.len() >= max_matches {
                        break;
                    }
                }
            } else if let Some(ref regex) = re {
                if let Ok(text) = std::str::from_utf8(&doc.bytes) {
                    for m in regex.find_iter(text) {
                        push_match(&doc.rel_path, &doc.bytes, m.start(), &mut matches);
                        if matches.len() >= max_matches {
                            break;
                        }
                    }
                }
            }
        }

        Ok(SearchResult {
            matches,
            files_scanned,
            total_indexed: self.docs.len(),
            elapsed_ms: t0.elapsed().as_secs_f64() * 1000.0,
        })
    }

    pub fn glob(&self, pattern: &str, limit: usize) -> Result<Vec<String>> {
        let mut builder = GlobSetBuilder::new();
        builder.add(Glob::new(pattern)?);
        let set = builder.build()?;
        let mut out = Vec::new();
        for p in &self.all_paths {
            if set.is_match(p) {
                out.push(p.clone());
                if out.len() >= limit {
                    break;
                }
            }
        }
        Ok(out)
    }
}

fn push_match(rel_path: &str, bytes: &[u8], pos: usize, matches: &mut Vec<GrepMatch>) {
    let line_start = memchr::memrchr(b'\n', &bytes[..pos])
        .map(|i| i + 1)
        .unwrap_or(0);
    let line_end = memchr::memchr(b'\n', &bytes[pos..])
        .map(|i| pos + i)
        .unwrap_or(bytes.len());
    let line_no = memchr::memchr_iter(b'\n', &bytes[..line_start]).count() + 1;
    let snippet = std::str::from_utf8(&bytes[line_start..line_end]).unwrap_or("");
    let text = if snippet.chars().count() <= 240 {
        snippet.to_string()
    } else {
        snippet.chars().take(240).collect::<String>() + "..."
    };
    matches.push(GrepMatch {
        path: rel_path.to_string(),
        line: line_no,
        column: pos - line_start + 1,
        text,
    });
}

pub struct SearchEngine {
    indices: DashMap<PathBuf, Arc<WorkspaceIndex>>,
}

impl SearchEngine {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            indices: DashMap::new(),
        })
    }

    pub fn get_or_build(&self, root: &Path) -> Arc<WorkspaceIndex> {
        let canon = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        if let Some(existing) = self.indices.get(&canon) {
            return existing.clone();
        }
        let idx = Arc::new(WorkspaceIndex::build(&canon));
        self.indices.insert(canon, idx.clone());
        idx
    }

    pub fn invalidate(&self, root: &Path) {
        let canon = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        self.indices.remove(&canon);
    }
}

fn is_subseq(needle: &str, haystack: &str) -> bool {
    let mut it = haystack.chars();
    for nc in needle.chars() {
        if !it.any(|hc| hc == nc) {
            return false;
        }
    }
    true
}

fn intersect_sorted(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(a.len().min(b.len()));
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        match a[i].cmp(&b[j]) {
            std::cmp::Ordering::Equal => {
                out.push(a[i]);
                i += 1;
                j += 1;
            }
            std::cmp::Ordering::Less => i += 1,
            std::cmp::Ordering::Greater => j += 1,
        }
    }
    out
}

fn extract_trigram_literals(pattern: &str) -> Vec<String> {
    let mut out = Vec::new();
    for part in pattern.split('|') {
        let cleaned = part.trim_start_matches('^').trim_end_matches('$');
        if !cleaned.chars().any(|c| {
            matches!(
                c,
                '.' | '*' | '+' | '?' | '[' | ']' | '(' | ')' | '{' | '}' | '\\'
            )
        }) && cleaned.len() >= 3
        {
            out.push(cleaned.to_string());
        } else {
            return Vec::new();
        }
    }
    out
}
