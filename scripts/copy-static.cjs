#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

/**
 * Normalize line endings to LF (Unix-style)
 * Fixes #166: Templates shipped with CRLF cause git changes on Linux/WSL
 */
function normalizeLineEndings(content) {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Copy a file, normalizing line endings for markdown files
 */
function copyFile(srcPath, destPath) {
  if (srcPath.endsWith('.md')) {
    const content = fs.readFileSync(srcPath, 'utf-8');
    fs.writeFileSync(destPath, normalizeLineEndings(content), 'utf-8');
  } else {
    fs.copyFileSync(srcPath, destPath);
  }
}

function copyDir(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }

  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      copyFile(srcPath, destPath);
    }
  }
}

// Copy markdown directory
const markdownSrc = path.join(__dirname, '..', 'src', 'markdown');
const markdownDest = path.join(__dirname, '..', 'dist', 'markdown');

if (fs.existsSync(markdownSrc)) {
  copyDir(markdownSrc, markdownDest);
  console.log('✓ Copied markdown files');
}

// Copy locales directory
const localesSrc = path.join(__dirname, '..', 'src', 'locales');
const localesDest = path.join(__dirname, '..', 'dist', 'locales');

if (fs.existsSync(localesSrc)) {
  copyDir(localesSrc, localesDest);
  console.log('✓ Copied locale files');
}

const publicDest = path.join(__dirname, '..', 'dist', 'dashboard', 'public');

// Ensure public directory exists
if (!fs.existsSync(publicDest)) {
  fs.mkdirSync(publicDest, { recursive: true });
}

// The package "open" looks for this script next to the code, and uses it on Linux to open the browser
fs.copyFileSync(path.join(__dirname, '..', 'node_modules', 'open', 'xdg-open'), path.join(__dirname, '..', 'dist', 'xdg-open'));

// Copy the favicon
copyDir(path.join(__dirname, '..', 'src', 'dashboard', 'public'), publicDest);

// Copy dashboard build as the main dashboard
const newDashSrc = path.join(__dirname, '..', 'src', 'dashboard_frontend', 'dist');

if (fs.existsSync(newDashSrc)) {
  // Copy all files from new dashboard to public root
  copyDir(newDashSrc, publicDest);
  console.log('✓ Copied dashboard as main dashboard');
}