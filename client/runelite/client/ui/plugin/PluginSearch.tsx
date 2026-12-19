import { useLayoutEffect, useRef, useState } from "react";
import { runeliteImage } from "@runelite/client/ui/runeliteImages";

export function PluginSearch({ label, text, setText, categories }: {
    label: string;
    text: string;
    setText: (text: string) => void;
    categories: string[];
}): JSX.Element {
    const [open, setOpen] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const selecting = useRef(false);

    useLayoutEffect(() => {
        if (open) menu.current?.querySelector("button")?.focus();
        if (selecting.current) {
            selecting.current = false;
            input.current?.focus();
            input.current?.select();
        }
    }, [open, text]);

    return (
        <div className="rl-plugin-search-bar">
            <div className="rl-plugin-search"
                onBlur={event => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
                }}
                onKeyDown={event => {
                    if (event.key !== "Escape") return;
                    event.stopPropagation();
                    event.preventDefault();
                    if (open) {
                        setOpen(false);
                        trigger.current?.focus();
                    } else if (text) setText("");
                    else input.current?.blur();
                }}>
                <img className="rl-plugin-search-icon" src={runeliteImage("search.png")} alt=""
                    width={24} height={24} onClick={() => input.current?.focus()} />
                <input ref={input} type="search" aria-label={label} value={text}
                    onFocus={() => setOpen(false)}
                    onChange={event => setText(event.target.value)} />
                {text ? (
                    <button type="button" className="rl-plugin-search-clear" aria-label="Clear search"
                        onClick={() => { setText(""); input.current?.focus(); }}>×</button>
                ) : categories.length > 0 && (
                    <button type="button" ref={trigger} className="rl-plugin-categories" aria-label="Plugin categories"
                        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
                        onKeyDown={event => {
                            if (event.key === "ArrowDown") {
                                event.preventDefault();
                                setOpen(true);
                            }
                        }}>...</button>
                )}
                {open && (
                    <div ref={menu} className="rl-plugin-category-menu rl-sidebar-scrollable"
                        role="menu" aria-label="Plugin categories" onMouseDown={event => event.preventDefault()}
                        onKeyDown={event => {
                            const items = event.currentTarget.querySelectorAll("button");
                            const index = Array.from(items).indexOf(event.target as HTMLButtonElement);
                            const next = event.key === "ArrowDown" ? (index + 1) % items.length
                                : event.key === "ArrowUp" ? (index + items.length - 1) % items.length
                                : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : undefined;
                            if (next === undefined) return;
                            event.preventDefault();
                            event.stopPropagation();
                            items[next].focus();
                        }}>
                        {categories.map(category => (
                            <button key={category} type="button" role="menuitem" tabIndex={-1}
                                onClick={() => {
                                    setOpen(false);
                                    selecting.current = true;
                                    setText(category);
                                }}>{category}</button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
