import { Notice, Plugin, TFile } from "obsidian";
import { PluginSettings } from "./types";
import { isPathInExcludedFolder } from "./exclusions";
import { processBatch } from "./batch";

// Legacy raster formats only — modern/efficient formats (webp, avif, heic)
// are never auto-converted, matching batch behavior.
const WATCHED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "bmp", "gif"]);

// Delay so Obsidian core / Sync finishes writing and indexing the file
// before we read it. Also coalesces rapid duplicate create events.
const WATCH_DELAY_MS = 1500;

// Bulk restores (e.g. Sync) can create dozens of files at once —
// aggregate those into a single Notice instead of one per file.
const NOTICE_DELAY_MS = 3000;

/**
 * Safety net for images that bypass the editor pipeline: Android/iOS
 * Share ("Import images to vault"), Sync, Web Clipper, or other plugins.
 * Those write directly via the vault, so editor-paste/drop never fire.
 *
 * On every new legacy image, reuses the batch pipeline (skip-small,
 * animated-GIF guard, WebP conversion, link-preserving rename).
 * Files this plugin itself just saved are already WebP (or deliberately
 * preserved), so they are naturally ignored or skipped — no loop.
 */
export function registerVaultWatcher(plugin: Plugin, settings: PluginSettings) {
    const pending = new Set<string>();
    let convertedSinceNotice = 0;
    let noticeTimer: number | undefined;

    const flushNotice = () => {
        const count = convertedSinceNotice;
        convertedSinceNotice = 0;
        noticeTimer = undefined;
        if (count <= 0) return;
        new Notice(
            count === 1
                ? "Compressed shared image to webp."
                : `Compressed ${count} shared images to webp.`
        );
    };

    const notifyConverted = () => {
        convertedSinceNotice++;
        if (noticeTimer !== undefined) return;
        noticeTimer = window.setTimeout(flushNotice, NOTICE_DELAY_MS);
    };

    plugin.register(() => {
        if (noticeTimer !== undefined) {
            window.clearTimeout(noticeTimer);
            noticeTimer = undefined;
        }
    });

    plugin.registerEvent(
        plugin.app.vault.on("create", (file) => {
            if (!(file instanceof TFile)) return;
            if (!settings.enableAutoConversion) return;
            if (!WATCHED_EXTENSIONS.has(file.extension.toLowerCase())) return;
            if (isPathInExcludedFolder(file.path, settings.excludedFolders)) return;
            if (pending.has(file.path)) return;
            pending.add(file.path);

            window.setTimeout(() => {
                void convertSharedImage(plugin, settings, file.path, notifyConverted).finally(() => {
                    pending.delete(file.path);
                });
            }, WATCH_DELAY_MS);
        })
    );
}

async function convertSharedImage(plugin: Plugin, settings: PluginSettings, path: string, onConverted: () => void): Promise<void> {
    try {
        // Re-checked here in case the switch was flipped during the delay.
        if (!settings.enableAutoConversion) return;
        const current = plugin.app.vault.getAbstractFileByPath(path);
        if (!(current instanceof TFile)) return;
        if (!WATCHED_EXTENSIONS.has(current.extension.toLowerCase())) return;
        if (isPathInExcludedFolder(current.path, settings.excludedFolders)) return;

        const result = await processBatch(plugin, settings, [current], () => undefined);
        if (result.converted > 0) {
            onConverted();
        }
    } catch (err) {
        console.warn(`Auto-compress skipped ${path}:`, err);
    }
}
