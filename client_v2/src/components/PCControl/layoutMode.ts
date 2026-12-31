import { createMemo, createSignal, onCleanup, onMount } from 'solid-js';

export type LayoutModeChoice = 'auto' | 'desktop' | 'mobile';

export const LAYOUT_MODE_STORAGE_KEY = 'pccontrol_layout_mode';

const WIDE_VIEWPORT_PX = 1100;

export const layoutModeChoices: LayoutModeChoice[] = ['auto', 'desktop', 'mobile'];

export const readLayoutModeChoice = (): LayoutModeChoice => {
    try {
        const value = localStorage.getItem(LAYOUT_MODE_STORAGE_KEY);
        if (value === 'desktop' || value === 'mobile' || value === 'auto') {
            return value;
        }
    } catch {
        // localStorage may be unavailable; fall through to the default.
    }
    return 'auto';
};

export const effectiveWideLayout = (choice: LayoutModeChoice, viewportWidth: number): boolean => {
    if (choice === 'desktop') {
        return true;
    }
    if (choice === 'mobile') {
        return false;
    }
    return viewportWidth >= WIDE_VIEWPORT_PX;
};

export const useWideLayout = () => {
    const [choice, setChoice] = createSignal<LayoutModeChoice>(readLayoutModeChoice());
    const [fontSize, setFontSize] = createSignal<FontSizeChoice>(readFontSizeChoice());
    const [viewportWidth, setViewportWidth] = createSignal(
        typeof window === 'undefined' ? 0 : window.innerWidth,
    );

    onMount(() => {
        const onResize = () => setViewportWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        onCleanup(() => window.removeEventListener('resize', onResize));
    });

    const wide = createMemo(() => effectiveWideLayout(choice(), viewportWidth()));
    const fontScale = createMemo(() => effectiveFontScale(fontSize(), wide()));

    const select = (mode: LayoutModeChoice) => {
        setChoice(mode);
        try {
            localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, mode);
        } catch {
            // Ignore storage failures; the choice still applies to this page.
        }
    };

    const selectFontSize = (mode: FontSizeChoice) => {
        setFontSize(mode);
        try {
            localStorage.setItem(FONT_SIZE_STORAGE_KEY, mode);
        } catch {
            // Ignore storage failures; the choice still applies to this page.
        }
    };

    return { choice, wide, select, fontSize, fontScale, selectFontSize };
};

export type FontSizeChoice = 'auto' | 'small' | 'normal' | 'large';

export const FONT_SIZE_STORAGE_KEY = 'pccontrol_font_size';

export const fontSizeChoices: FontSizeChoice[] = ['auto', 'small', 'normal', 'large'];

export const readFontSizeChoice = (): FontSizeChoice => {
    try {
        const value = localStorage.getItem(FONT_SIZE_STORAGE_KEY);
        if (value === 'small' || value === 'normal' || value === 'large' || value === 'auto') {
            return value;
        }
    } catch {
        // localStorage may be unavailable; fall through to the default.
    }
    return 'auto';
};

// effectiveFontScale maps the choice to a zoom factor applied to the PC Control
// pages. Auto follows the effective layout width: compact layout gets a smaller
// font so wide tables do not overlap on narrow screens.
export const effectiveFontScale = (choice: FontSizeChoice, wideLayout: boolean): number => {
    if (choice === 'small') {
        return 0.85;
    }
    if (choice === 'large') {
        return 1.2;
    }
    if (choice === 'normal') {
        return 1;
    }
    return wideLayout ? 1 : 0.85;
};
