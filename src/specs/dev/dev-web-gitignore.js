// .gitignore templates and the builder that merges them without repeating rules.

const T = (id, name, group, lines, keywords = '') => ({ id, name, group, keywords, lines: lines.trim().split('\n').map(l => l.trimEnd()) })

export const GITIGNORE_TEMPLATES = [
  // Languages and runtimes
  T('node', 'Node.js', 'language', `
# Dependencies
node_modules/
jspm_packages/
# Logs
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*
# Package manager state
.npm/
.pnpm-store/
.yarn/cache/
.yarn/unplugged/
.yarn/install-state.gz
.pnp.*
# Build output and coverage
dist/
build/
coverage/
.nyc_output/
# Caches
.eslintcache
.cache/
*.tsbuildinfo`, 'javascript typescript npm yarn pnpm'),
  T('python', 'Python', 'language', `
# Bytecode
__pycache__/
*.py[cod]
*$py.class
# Virtual environments
.venv/
venv/
env/
# Packaging
build/
dist/
*.egg-info/
.eggs/
wheels/
# Test and tool caches
.pytest_cache/
.mypy_cache/
.ruff_cache/
.tox/
.nox/
.coverage
.coverage.*
htmlcov/`, 'pip poetry django flask'),
  T('java', 'Java', 'language', `
*.class
*.jar
*.war
*.ear
*.log
hs_err_pid*
replay_pid*`, 'jvm'),
  T('kotlin', 'Kotlin', 'language', `
*.class
.kotlin/`, 'jvm android'),
  T('go', 'Go', 'language', `
# Binaries
*.exe
*.exe~
*.dll
*.so
*.dylib
# Test binaries and coverage
*.test
*.out
# Workspace files
go.work
go.work.sum`, 'golang'),
  T('rust', 'Rust', 'language', `
/target/
**/*.rs.bk
*.pdb`, 'cargo'),
  T('cpp', 'C and C++', 'language', `
# Objects and libraries
*.o
*.obj
*.a
*.lib
*.so
*.so.*
*.dylib
*.dll
# Executables
*.exe
*.out
*.app
# Precompiled headers and dependency files
*.gch
*.pch
*.d
# CMake
build/
cmake-build-*/
CMakeFiles/
CMakeCache.txt
cmake_install.cmake
compile_commands.json`, 'c c++ cmake make'),
  T('dotnet', 'C# and .NET', 'language', `
bin/
obj/
.vs/
*.user
*.suo
*.rsuser
*.userprefs
[Dd]ebug/
[Rr]elease/
x64/
x86/
*.nupkg
TestResults/
*.trx`, 'csharp visual studio dotnet nuget'),
  T('php', 'PHP and Composer', 'language', `
/vendor/
composer.phar
.phpunit.result.cache
.php-cs-fixer.cache`, 'composer'),
  T('ruby', 'Ruby', 'language', `
*.gem
/.bundle/
/vendor/bundle/
/coverage/
.byebug_history`, 'bundler gem'),
  T('swift', 'Swift and Xcode', 'language', `
# Xcode
xcuserdata/
*.xcuserstate
DerivedData/
*.ipa
*.dSYM.zip
*.dSYM
# Swift Package Manager
.build/
.swiftpm/
# CocoaPods and Carthage (remove Pods/ if you commit it)
Pods/
Carthage/Build/`, 'ios macos xcode cocoapods'),
  T('dart', 'Dart and Flutter', 'language', `
.dart_tool/
.packages
.pub-cache/
.pub/
build/
.flutter-plugins
.flutter-plugins-dependencies`, 'flutter'),
  T('elixir', 'Elixir', 'language', `
/_build/
/deps/
/cover/
/doc/
erl_crash.dump
*.ez`, 'phoenix erlang'),
  T('scala', 'Scala and sbt', 'language', `
target/
project/target/
project/project/
.bsp/
.bloop/
.metals/`, 'sbt'),
  T('haskell', 'Haskell', 'language', `
dist-newstyle/
.stack-work/
*.hi
*.o
*.dyn_hi
*.dyn_o`, 'cabal stack'),
  T('r', 'R', 'language', `
.Rhistory
.Rapp.history
.RData
.Ruserdata
.Rproj.user/`, 'rstudio'),
  T('latex', 'LaTeX', 'language', `
*.aux
*.log
*.out
*.toc
*.lof
*.lot
*.bbl
*.blg
*.bcf
*.run.xml
*.fls
*.fdb_latexmk
*.synctex.gz
*.nav
*.snm
*.vrb`, 'tex overleaf'),

  // Frameworks and tools
  T('gradle', 'Gradle', 'framework', `
.gradle/
build/
!gradle/wrapper/gradle-wrapper.jar`, 'java kotlin android'),
  T('maven', 'Maven', 'framework', `
target/
pom.xml.tag
pom.xml.releaseBackup
pom.xml.versionsBackup
release.properties
dependency-reduced-pom.xml
.mvn/timing.properties
!.mvn/wrapper/maven-wrapper.jar`, 'java'),
  T('android', 'Android', 'framework', `
*.apk
*.aab
*.ap_
*.dex
.gradle/
build/
local.properties
captures/
.externalNativeBuild/
.cxx/
# Signing keys
*.jks
*.keystore`, 'android studio kotlin java'),
  T('nextjs', 'Next.js', 'framework', `
/.next/
/out/
next-env.d.ts
.vercel/
*.tsbuildinfo`, 'react vercel'),
  T('nuxt', 'Nuxt', 'framework', `
.nuxt/
.output/
.data/
.nitro/
.cache/
dist/`, 'vue'),
  T('vite', 'Vite', 'framework', `
dist/
dist-ssr/
*.local`, 'react vue svelte'),
  T('angular', 'Angular', 'framework', `
/dist/
/tmp/
/out-tsc/
/.angular/cache/
.sass-cache/`, 'typescript'),
  T('django', 'Django', 'framework', `
*.log
local_settings.py
db.sqlite3
db.sqlite3-journal
media/
staticfiles/`, 'python'),
  T('rails', 'Ruby on Rails', 'framework', `
/log/*
/tmp/*
!/log/.keep
!/tmp/.keep
/storage/*
!/storage/.keep
/public/assets/
/config/master.key`, 'ruby'),
  T('laravel', 'Laravel', 'framework', `
/vendor/
/node_modules/
/public/build/
/public/hot
/public/storage
/storage/*.key
.env.backup
.phpunit.result.cache`, 'php'),
  T('unity', 'Unity', 'framework', `
/[Ll]ibrary/
/[Tt]emp/
/[Oo]bj/
/[Bb]uild/
/[Bb]uilds/
/[Ll]ogs/
/[Uu]ser[Ss]ettings/
/[Mm]emoryCaptures/
*.csproj
*.sln
*.suo
*.user
*.pidb
*.unityproj
crashlytics-build.properties`, 'game c#'),
  T('terraform', 'Terraform', 'framework', `
.terraform/
*.tfstate
*.tfstate.*
crash.log
crash.*.log
*.tfvars
*.tfvars.json
override.tf
override.tf.json
*_override.tf
*_override.tf.json`, 'infrastructure hcl'),
  T('jupyter', 'Jupyter notebooks', 'framework', `
.ipynb_checkpoints/
profile_default/
ipython_config.py`, 'python notebook ipython'),
  T('hugo', 'Hugo', 'framework', `
/public/
/resources/_gen/
.hugo_build.lock`, 'static site'),
  T('jekyll', 'Jekyll', 'framework', `
_site/
.sass-cache/
.jekyll-cache/
.jekyll-metadata`, 'static site github pages'),
  T('env', 'Secrets and .env files', 'framework', `
.env
.env.*
!.env.example
*.pem`, 'dotenv secrets keys'),
  T('logs', 'Log files', 'framework', `
*.log
logs/`, 'logging'),

  // Operating systems
  T('macos', 'macOS', 'os', `
.DS_Store
.AppleDouble
.LSOverride
._*
.Spotlight-V100
.Trashes
.fseventsd
.TemporaryItems
.DocumentRevisions-V100`, 'mac apple finder'),
  T('windows', 'Windows', 'os', `
Thumbs.db
ehthumbs.db
ehthumbs_vista.db
[Dd]esktop.ini
$RECYCLE.BIN/
*.lnk
*.stackdump`, 'explorer'),
  T('linux', 'Linux', 'os', `
*~
.fuse_hidden*
.directory
.Trash-*
.nfs*`, 'gnome kde'),

  // Editors and IDEs
  T('vscode', 'Visual Studio Code', 'editor', `
.vscode/*
!.vscode/settings.json
!.vscode/tasks.json
!.vscode/launch.json
!.vscode/extensions.json
.history/`, 'vs code'),
  T('jetbrains', 'JetBrains IDEs', 'editor', `
.idea/
*.iml
*.iws
out/`, 'intellij webstorm pycharm android studio rider'),
  T('vim', 'Vim', 'editor', `
[._]*.sw[a-p]
*~
Session.vim
.netrwhist
tags`, 'neovim'),
  T('emacs', 'Emacs', 'editor', `
*~
\\#*\\#
.\\#*
*.elc
auto-save-list/
.projectile`, ''),
  T('sublime', 'Sublime Text', 'editor', `
*.sublime-workspace
*.tmlanguage.cache
*.tmPreferences.cache
*.stTheme.cache`, ''),
  T('eclipse', 'Eclipse', 'editor', `
.metadata/
.settings/
.project
.classpath
.factorypath
bin/`, 'java'),
]

export const TEMPLATE_GROUPS = [
  { value: 'language', label: 'Languages' },
  { value: 'framework', label: 'Frameworks and tools' },
  { value: 'os', label: 'Operating systems' },
  { value: 'editor', label: 'Editors' },
]

const isRule = line => line.trim() && !line.trim().startsWith('#')

/**
 * Builds a .gitignore from template ids (in the list's own order) plus extra lines.
 * A rule that an earlier section already has is left out; comments stay with their rules.
 * Returns { text, rules, skipped }.
 */
export function buildGitignore(ids, { extra = '', headings = true } = {}) {
  const chosen = GITIGNORE_TEMPLATES.filter(t => ids.includes(t.id))
  const seen = new Set()
  const sections = []
  let rules = 0
  let skipped = 0
  const extraLines = extra.split(/\r\n|\r|\n/).map(l => l.trimEnd())
  const blocks = [...chosen.map(t => ({ name: t.name, lines: t.lines })), ...(extraLines.some(isRule) ? [{ name: 'Your own rules', lines: extraLines }] : [])]
  for (const block of blocks) {
    const kept = []
    let pendingComments = []
    for (const line of block.lines) {
      if (!line.trim()) continue
      if (!isRule(line)) {
        if (headings) pendingComments.push(line)
        continue
      }
      const rule = line.trim()
      if (seen.has(rule)) { skipped++; continue }
      seen.add(rule)
      rules++
      kept.push(...pendingComments, rule)
      pendingComments = []
    }
    if (!kept.length) continue
    sections.push(headings ? [`# ── ${block.name} ──`, ...kept].join('\n') : kept.join('\n'))
  }
  return { text: sections.length ? `${sections.join('\n\n')}\n` : '', rules, skipped }
}

/** Template ids that match a search (name, id or keywords). */
export function findTemplates(query) {
  const q = query.trim().toLowerCase()
  if (!q) return GITIGNORE_TEMPLATES.map(t => t.id)
  return GITIGNORE_TEMPLATES.filter(t => `${t.name} ${t.id} ${t.keywords}`.toLowerCase().includes(q)).map(t => t.id)
}
