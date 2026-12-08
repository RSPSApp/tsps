"use strict";
// Local rank UI stays outside the generated shared website bundle.
window.LocalRankTable = {
  mount(container, el) {
    const columns = [["username", "Username"], ["rank", "Rank"], ["combat", "Combat"], ["total", "Total"]];
    function render({ players, ranks, query, sort, selected, ranksDisabled, onSort, onSelect, onRank }) {
      const definitions = new Map(ranks.map(rank => [rank.id, rank]));
      const rankOf = player => definitions.get(player.rankId);
      const needle = query.trim().toLowerCase();
      const value = player => sort.key === "rank" ? rankOf(player)?.name ?? "" : player[sort.key] ?? -1;
      const visible = players.filter(player => player.username.toLowerCase().includes(needle)).sort((a, b) => {
        const left = value(a), right = value(b);
        const difference = typeof left === "string" ? left.localeCompare(String(right)) : left - right;
        return (sort.desc ? -difference : difference) || a.username.localeCompare(b.username);
      });
      if (!visible.length) {
        container.replaceChildren(el("p", { className: "host-player-empty", text: players.length ? "No players match that search." : "No saved players yet." }));
        return;
      }
      const headings = columns.map(([key, label]) => el("th", {
        scope: "col", className: "host-player-sortable" + (["combat", "total"].includes(key) ? " host-player-num" : ""),
        tabIndex: 0, "aria-sort": sort.key === key ? sort.desc ? "descending" : "ascending" : "none",
        text: label + (sort.key === key ? sort.desc ? " ↓" : " ↑" : ""),
        onclick: () => onSort(key), onkeydown(event) {
          if (["Enter", " "].includes(event.key)) { event.preventDefault(); onSort(key); }
        },
      }));
      const rows = visible.map(player => {
        const rank = rankOf(player);
        const picker = el("select", {
          "aria-label": "Rank for " + player.username, disabled: ranksDisabled,
          title: rank ? "Permission level " + rank.permissionLevel : "Unknown rank; ordinary player access",
          onchange: event => onRank(player, Number(event.target.value)),
        }, ranks.map(entry => el("option", { value: entry.id, text: entry.name + " (level " + entry.permissionLevel + ")" })));
        if (!rank) picker.append(el("option", { value: player.rankId, text: "Unknown rank" }));
        picker.value = String(player.rankId);
        const crown = rank?.crown;
        const crownUrl = crown?.kind === "sprite" ? "/api/sprites?id=" + encodeURIComponent(crown.id)
          : crown?.kind === "mod-icon" && [0, 1].includes(crown.id) ? "/panel/" + (crown.id === 0 ? "silver" : "gold") + "-crown.png" : null;
        const image = crownUrl ? el("img", { src: crownUrl, alt: "", className: "host-rank-crown" }) : null;
        const status = player.online ? "Online" : "Offline";
        return el("tr", { className: player.id === selected ? "host-player-selected" : "", onclick: () => onSelect(player) }, [
          el("td", null, [el("button", { type: "button", className: "host-player-name", onclick(event) { event.stopPropagation(); onSelect(player); } }, [
            el("span", { className: player.online ? "host-player-online" : "host-player-offline", title: status }, [
              el("span", { className: "host-visually-hidden", text: status + ": " }),
            ]), player.username,
          ])]),
          el("td", { className: "host-player-rights", onclick: event => event.stopPropagation() }, [
            el("span", { className: "host-rights-select" }, [
              el("span", { className: "host-rights-crown" }, image ? [image] : []), picker,
            ]),
          ]),
          el("td", { className: "host-player-num", text: String(player.combat ?? "—") }),
          el("td", { className: "host-player-num", text: String(player.total ?? "—") }),
        ]);
      });
      container.replaceChildren(el("table", { className: "host-player-table" }, [
        el("thead", null, [el("tr", null, headings)]), el("tbody", null, rows),
      ]));
    }
    return { render, error: message => container.replaceChildren(el("p", { className: "host-player-empty", text: message })) };
  },
};
