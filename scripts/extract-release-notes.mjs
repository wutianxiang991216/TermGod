import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let tag = '';
  let out = 'release-notes.md';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--tag' && argv[i + 1]) {
      tag = argv[++i];
    } else if (arg.startsWith('--tag=')) {
      tag = arg.slice('--tag='.length);
    } else if (arg === '--out' && argv[i + 1]) {
      out = argv[++i];
    } else if (arg.startsWith('--out=')) {
      out = arg.slice('--out='.length);
    }
  }
  return { tag, out };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const args = parseArgs(process.argv.slice(2));
const wailsJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'wails.json'), 'utf8'));
const defaultVersion = String(wailsJson?.info?.productVersion || '0.1.0');
const rawTag = (args.tag || process.env.GITHUB_REF_NAME || `v${defaultVersion}`).trim();
const version = rawTag.replace(/^v/i, '') || defaultVersion;

const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const changelogText = fs.existsSync(changelogPath)
  ? fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n')
  : '';

const sectionHeaderRe = new RegExp(`^## \\[(?:v)?${escapeRegExp(version)}\\][^\\n]*\\n`, 'm');
const headerMatch = sectionHeaderRe.exec(changelogText);

let extractedBody = '';
if (headerMatch) {
  const bodyStart = headerMatch.index + headerMatch[0].length;
  const rest = changelogText.slice(bodyStart);
  const nextHeadingIdx = rest.search(/^## \[/m);
  extractedBody = (nextHeadingIdx === -1 ? rest : rest.slice(0, nextHeadingIdx)).trim();
}

if (!extractedBody) {
  extractedBody = `本次发布为 \`TermGod v${version}\`，完整提交变更见下方自动生成记录。`;
}

const fullNotes = [
  `## TermGod v${version} 更新说明`,
  '',
  extractedBody,
  '',
  '---',
  '',
  '## 📥 安装包下载说明',
  '',
  '| 平台 | 适用架构 / 发行版 | 文件名 | 说明 |',
  '| :--- | :--- | :--- | :--- |',
  `| Windows | x64 | \`TermGod-${version}-windows-amd64-setup.exe\` | NSIS 桌面安装版（含开始菜单/桌面快捷方式与自动卸载） |`,
  `| Windows | x64 | \`TermGod-${version}-windows-amd64-portable.zip\` | 便携免安装压缩包（解压即运行 \`TermGod.exe\`） |`,
  `| macOS | Universal (Apple Silicon + Intel) | \`TermGod-${version}-macos-universal.dmg\` / \`.zip\` | 支持 M1–M4 与 Intel Mac，拖入应用程序即可 |`,
  `| Linux | Ubuntu / Debian / 统信 UOS / 银河麒麟 | \`TermGod-${version}-linux-amd64.deb\` | 使用 \`sudo apt install ./TermGod-${version}-linux-amd64.deb\` 安装 |`,
  `| Linux | Fedora / RHEL / openEuler / Rocky | \`TermGod-${version}-linux-amd64.rpm\` | 使用 \`sudo dnf install ./TermGod-${version}-linux-amd64.rpm\` 安装 |`,
  `| Linux | x86_64 通用便携镜像 | \`TermGod-${version}-linux-amd64.AppImage\` | 赋权 \`chmod +x\` 后直接运行 |`,
  `| Linux | x86_64 压缩包 | \`TermGod-${version}-linux-amd64.tar.gz\` | 包含二进制文件、桌面图标与启动器配置 |`,
  `| 校验文件 | 全平台 | \`SHA256SUMS.txt\` | 所有发行产物 SHA-256 完整性校验值 |`,
  '',
  '## ⚠️ 首次运行提示',
  '',
  '- **Windows**：若 Microsoft Defender SmartScreen 提示“Windows 已保护你的电脑”，点击「更多信息」→「仍要运行」即可。',
  '- **macOS**（未配置 Apple 开发者签名证书时默认使用 ad-hoc 签名）：将 `TermGod.app` 拖入「应用程序」后，如提示无法验证开发者或“已损坏”，请在终端执行 `xattr -cr /Applications/TermGod.app` 后再打开，或在「系统设置 → 隐私与安全性」点击「仍要打开」。',
  '- **Linux**：推荐使用对应发行版的 `.deb` 或 `.rpm` 安装包（自动注册桌面图标与启动器菜单）；使用 `AppImage` 时需先执行 `chmod +x TermGod-*.AppImage`，若系统未预装 `libfuse2` 可使用 `--appimage-extract-and-run` 运行。',
  '',
].join('\n');

const outPath = path.isAbsolute(args.out) ? args.out : path.join(rootDir, args.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${fullNotes.trimEnd()}\n`, 'utf8');
console.log(`Generated release notes for v${version} -> ${outPath} (${fullNotes.length} chars)`);
