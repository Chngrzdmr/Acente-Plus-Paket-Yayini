require('dotenv').config({ override: true });
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const https = require('https');

const INITIAL_COMMIT_HASH = 'e7f79807e9471dba8f3507b880401e1d62be11e2';
const packageJsonPath = path.join(__dirname, 'package.json');
const packageLockJsonPath = path.join(__dirname, 'package-lock.json');
const yeniliklerPath = path.join(__dirname, 'yenilikler.txt');
const tempReleaseNotesPath = path.join(__dirname, 'release-notes.md');
const distPath = path.join(__dirname, 'dist');

// CLI Arguments
const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

console.log(`🚀 Acente Plus Release Automation started (Dry Run: ${isDryRun})\n`);

// Helper to run commands
function runCmd(cmd) {
    console.log(`💻 Executing: ${cmd}`);
    if (isDryRun) return '';
    try {
        return execSync(cmd, { encoding: 'utf8', stdio: 'pipe' }).trim();
    } catch (error) {
        console.error(`❌ Error executing command: ${cmd}`);
        console.error(error.stderr || error.message);
        process.exit(1);
    }
}

// GitHub API Request Helper
function apiRequest(method, apiPath, data, token) {
    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: 'api.github.com',
            path: apiPath,
            method: method,
            headers: {
                'User-Agent': 'NodeJS-Release-Script',
                'Authorization': `token ${token}`,
                'Content-Type': 'application/json'
            }
        }, res => {
            let resBody = '';
            res.on('data', chunk => resBody += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve(JSON.parse(resBody || '{}'));
                } else {
                    reject(new Error(`API Error: ${res.statusCode} ${resBody}`));
                }
            });
        });
        req.on('error', reject);
        if (data) {
            req.write(JSON.stringify(data));
        }
        req.end();
    });
}

async function main() {
    // 1. Read yenilikler.txt
    if (!fs.existsSync(yeniliklerPath)) {
        console.error(`❌ Error: yenilikler.txt does not exist at ${yeniliklerPath}`);
        process.exit(1);
    }

    let yeniliklerContent = fs.readFileSync(yeniliklerPath, 'utf8').trim();
    // Filter out helper comments
    const cleanedLines = yeniliklerContent
        .split('\n')
        .filter(line => !line.trim().startsWith('# Yenilikler'))
        .join('\n')
        .trim();

    if (!cleanedLines) {
        console.error('❌ Error: yenilikler.txt is empty! Please write some user-facing changes before publishing.');
        process.exit(1);
    }

    console.log('📝 Release Notes found:');
    console.log('--------------------------------------------');
    console.log(cleanedLines);
    console.log('--------------------------------------------\n');

    // 2. Read package.json and determine next version
    if (!fs.existsSync(packageJsonPath)) {
        console.error('❌ Error: package.json not found!');
        process.exit(1);
    }

    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    const currentVersion = packageJson.version;
    const versionParts = currentVersion.split('.').map(Number);
    if (versionParts.length !== 3 || versionParts.some(isNaN)) {
        console.error(`❌ Error: Invalid current version in package.json: ${currentVersion}`);
        process.exit(1);
    }

    // Increment patch version by default
    versionParts[2] += 1;
    const nextVersion = versionParts.join('.');
    console.log(`📌 Version bump: ${currentVersion} ➔ ${nextVersion}\n`);

    // 3. Write temporary release-notes.md for electron-builder
    if (!isDryRun) {
        fs.writeFileSync(tempReleaseNotesPath, cleanedLines, 'utf8');
        console.log(`✅ Created temporary release-notes.md`);
    } else {
        console.log(`[Dry Run] Would create release-notes.md with cleaned release notes`);
    }

    // 4. Update package.json & package-lock.json
    if (!isDryRun) {
        packageJson.version = nextVersion;
        fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2) + '\n', 'utf8');

        if (fs.existsSync(packageLockJsonPath)) {
            const packageLockJson = JSON.parse(fs.readFileSync(packageLockJsonPath, 'utf8'));
            packageLockJson.version = nextVersion;
            if (packageLockJson.packages && packageLockJson.packages['']) {
                packageLockJson.packages[''].version = nextVersion;
            }
            fs.writeFileSync(packageLockJsonPath, JSON.stringify(packageLockJson, null, 2) + '\n', 'utf8');
        }
        console.log(`✅ Updated package.json and package-lock.json to version ${nextVersion}`);
    } else {
        console.log(`[Dry Run] Would update version to ${nextVersion} in package.json and package-lock.json`);
    }

    // 5. Clean dist directory (keep only last 3 versions)
    if (fs.existsSync(distPath)) {
        const files = fs.readdirSync(distPath);
        const versionMap = {};

        files.forEach(file => {
            // Match AcentePlus-Setup-X.Y.Z.exe or AcentePlus-Setup-X.Y.Z.exe.blockmap
            const match = file.match(/^AcentePlus-Setup-(\d+\.\d+\.\d+)(?:\.exe|\.exe\.blockmap)$/);
            if (match) {
                const ver = match[1];
                if (!versionMap[ver]) {
                    versionMap[ver] = [];
                }
                versionMap[ver].push(file);
            }
        });

        const uniqueVersions = Object.keys(versionMap).sort((v1, v2) => {
            const p1 = v1.split('.').map(Number);
            const p2 = v2.split('.').map(Number);
            for (let i = 0; i < 3; i++) {
                if (p1[i] > p2[i]) return 1;
                if (p1[i] < p2[i]) return -1;
            }
            return 0;
        });

        console.log(`📦 Found built setup versions in dist: ${uniqueVersions.join(', ')}`);

        if (uniqueVersions.length > 2) {
            // If we are about to build nextVersion, we will add 1 more version.
            // To keep only 3 versions total including the new one, we must keep the top 2 existing versions,
            // and delete everything else.
            const keepCount = 2; // Keep top 2, because the build process will generate the 3rd (nextVersion).
            const versionsToKeep = uniqueVersions.slice(-keepCount);
            const versionsToDelete = uniqueVersions.slice(0, -keepCount);

            console.log(`🧹 Keeping versions: ${versionsToKeep.join(', ')} (next release will be the 3rd)`);
            console.log(`🧹 Deleting versions: ${versionsToDelete.join(', ')}`);

            versionsToDelete.forEach(ver => {
                versionMap[ver].forEach(file => {
                    const filePath = path.join(distPath, file);
                    console.log(`🗑️ Deleting old build file: ${file}`);
                    if (!isDryRun) {
                        fs.unlinkSync(filePath);
                    }
                });
            });
        } else {
            console.log(`🧹 No cleanup needed (less than 3 existing versions).`);
        }
    } else {
        console.log(`📂 No dist directory found at ${distPath}. Skipping cleanup.`);
    }
    console.log('');

    // 6. Git Operations
    // Stage and commit package files
    runCmd('git add package.json package-lock.json');
    runCmd(`git commit -m "chore: bump version to ${nextVersion}"`);

    // Create tag vX.Y.Z pointing to INITIAL_COMMIT_HASH (fb4f28d) to keep source code private
    runCmd(`git tag v${nextVersion} ${INITIAL_COMMIT_HASH}`);

    // Push the tag to public release repository
    runCmd(`git push origin v${nextVersion}`);

    // 7. Run electron-builder to build and publish
    const ghToken = process.env.GH_TOKEN;
    if (!ghToken) {
        console.error('❌ Error: GH_TOKEN environment variable is not set! Please set it before running the release script.');
        process.exit(1);
    }
    console.log(`\n🏗️ Building and publishing using electron-builder...`);
    if (!isDryRun) {
        try {
            execSync('npx electron-builder --win --x64 --publish always', {
                env: { ...process.env, GH_TOKEN: ghToken, GITHUB_TOKEN: ghToken },
                stdio: 'inherit'
            });
            console.log(`✅ Build and publish completed successfully!`);

            // Explicitly patch GitHub release body to ensure release notes are set
            try {
                console.log(`Updating release notes on GitHub for v${nextVersion}...`);
                const releases = await apiRequest('GET', '/repos/Chngrzdmr/Acente-Plus-Paket-Yayini/releases', null, ghToken);
                const release = releases.find(r => r.tag_name === `v${nextVersion}`);
                if (release && release.id) {
                    await apiRequest('PATCH', `/repos/Chngrzdmr/Acente-Plus-Paket-Yayini/releases/${release.id}`, {
                        body: cleanedLines,
                        draft: false
                    }, ghToken);
                    console.log(`✅ GitHub release notes updated and release published successfully!`);
                }
            } catch (apiError) {
                console.warn(`⚠️ Warning: Could not update release notes on GitHub: ${apiError.message}`);
            }

        } catch (buildError) {
            console.error(`❌ Build and publish failed!`);
            process.exit(1);
        }
    } else {
        console.log(`[Dry Run] Would run: npx electron-builder --win --x64 --publish always`);
    }

    // 8. Cleanup and commit
    if (!isDryRun) {
        // Delete temp release notes file
        if (fs.existsSync(tempReleaseNotesPath)) {
            fs.unlinkSync(tempReleaseNotesPath);
        }

        // Clear yenilikler.txt
        const initialYenilikler = '# Yenilikler (Bu dosyaya sadece kullanıcıyı ilgilendiren özellikleri yazın)\n\n';
        fs.writeFileSync(yeniliklerPath, initialYenilikler, 'utf8');
        console.log(`✅ Cleared yenilikler.txt`);

        // Commit the cleared yenilikler.txt so it's clean for the next feature
        try {
            execSync('git add yenilikler.txt', { stdio: 'ignore' });
            execSync('git commit -m "chore: reset changelog for next release cycle"', { stdio: 'ignore' });
            console.log(`✅ Committed cleared changelog state.`);
        } catch (gitErr) {
            console.log(`⚠️ Warning: could not commit cleared changelog state.`);
        }
    } else {
        console.log(`[Dry Run] Would delete release-notes.md and clear yenilikler.txt`);
    }

    console.log(`\n🎉 Release Process ${isDryRun ? 'dry-run ' : ''}completed successfully!`);
}

main().catch(err => {
    console.error('❌ Automation script failed:', err);
    process.exit(1);
});
