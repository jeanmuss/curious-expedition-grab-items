(function () {
  "use strict";

  var MOD_ID = "tce-local-achievement-helper";
  var SAFE_FUNDS_MAX = 999999;
  var PAGE_SIZE = 25;
  var CATEGORY_DEFS = [
    ["all", "全部", "All"],
    ["achievement", "成就图鉴", "Achievement gallery"],
    ["events", "事件辅助", "Event assistance"],
    ["supplies", "探险装备", "Expedition gear"],
    ["combat", "武器与战斗", "Weapons & combat"],
    ["provisions", "补给与理智", "Provisions & sanity"],
    ["treasure", "宝物与战利品", "Treasure & trophies"],
    ["collection", "研究与收藏", "Research & collections"],
    ["occult", "神秘物品与书页", "Occult items & tome pages"],
    ["quest", "任务物品", "Quest items"],
    ["trade", "交易物品", "Trade goods"],
    ["specimen", "动物与标本", "Animals & specimens"],
    ["other", "其他", "Other"]
  ];
  var state = {
    open: false,
    page: 0,
    category: "all",
    query: "",
    items: [],
    root: null,
    grid: null,
    status: null,
    fundsInfo: null,
    capacityInfo: null,
    textEn: null,
    textZh: null
  };

  function game() {
    return window.main || null;
  }

  function isChinese() {
    var main = game();
    var id = main && main.getLangId ? String(main.getLangId()) : "";
    return id.toLowerCase().indexOf("zh") === 0;
  }

  function ui(zh, en) {
    return isChinese() ? zh : en;
  }

  function log(message) {
    if (window.console && console.log) console.log("[" + MOD_ID + "] " + message);
  }

  function activeExpedition() {
    var main = game();
    return !!(
      modEnabled() &&
      main &&
      main.getMainState &&
      main.getMainState() === "game" &&
      main.exped &&
      main.exped.shipArrived &&
      main.party &&
      !main.gameOver &&
      !main.showingOutro
    );
  }

  function safeToChange() {
    var main = game();
    if (!activeExpedition()) return false;
    if (main.showingChallenge) return false;
    if (main.events && main.events.showingEventDialogue) return false;
    if (main.barter && main.barter.isActive) return false;
    if (main.isWarping && main.isWarping()) return false;
    return true;
  }

  function showStatus(message, type) {
    if (!state.status) return;
    state.status.textContent = message;
    state.status.className = "tce-ah-status " + (type || "info");
  }

  function parseCsv(text) {
    var rows = [];
    var row = [];
    var field = "";
    var quoted = false;
    for (var i = 0; i < text.length; i += 1) {
      var ch = text.charAt(i);
      if (quoted) {
        if (ch === '"' && text.charAt(i + 1) === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          quoted = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field.replace(/\r$/, ""));
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    if (field || row.length) {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
    }
    return rows;
  }

  function loadTextFile(language) {
    var result = {};
    try {
      var fs = require("fs");
      var path = require("path");
      var base = window.rootPath || (typeof rootPath !== "undefined" ? rootPath : __dirname);
      var content = fs.readFileSync(path.join(base, "langs", language, "tce_texts.csv"), "utf8");
      parseCsv(content).forEach(function (row) {
        if (row.length >= 2 && row[0] && row[0].charAt(0) !== "@") result[row[0].replace(/^\uFEFF/, "")] = row[1];
      });
    } catch (error) {
      log("Could not load " + language + " text file: " + error.message);
    }
    return result;
  }

  function ensureBilingualTexts() {
    if (!state.textEn) state.textEn = loadTextFile("en");
    if (!state.textZh) state.textZh = loadTextFile("zh-CN");
  }

  function cleanDisplayText(text, fallback) {
    if (Array.isArray(text)) text = text[0];
    text = String(text == null ? fallback : text);
    text = text.split("|")[0];
    text = text.replace(/\{\[[^\]]+\]\}/g, "");
    text = text.replace(/\{[^}]+\}/g, "");
    text = text.replace(/\$[^\s,.;:!?，。；：！？]+/g, "");
    text = text.replace(/<[^>]+>/g, "");
    text = text.replace(/\s+/g, " ").replace(/^[\s\-–—:：·]+|[\s\-–—:：·]+$/g, "");
    return text || fallback;
  }

  function translatedName(value, language, fallback) {
    ensureBilingualTexts();
    var key = String(value || "");
    var normalized = key.replace(/^txt-/, "");
    var dictionary = language === "zh" ? state.textZh : state.textEn;
    var text = dictionary[key];
    if (text == null) text = dictionary[normalized];
    if (text == null && language === "en" && window.config && config.enTexts) {
      text = config.enTexts[key] == null ? config.enTexts[normalized] : config.enTexts[key];
    }
    return cleanDisplayText(text, fallback);
  }

  function readableFallback(id) {
    return String(id || "Unknown item")
      .replace(/^txt-/, "")
      .replace(/^it-/, "")
      .replace(/-name$/, "")
      .replace(/[-_]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/\b\w/g, function (letter) { return letter.toUpperCase(); });
  }

  function inferredNameKey(item) {
    if (item.name) return item.name;
    var id = String(item.id || "");
    if (/^it-painting-(native|location|shrine)-[2-4]$/.test(id)) return id.replace(/-[2-4]$/, "-1") + "-name";
    if (id === "it-pelt-sabertooth-white") return "it-pelt-sabertooth-name";
    return id + "-name";
  }

  function flag(item, name) {
    if (!item || item.flags == null) return false;
    if (typeof item.flags === "string") return item.flags.indexOf(name) >= 0;
    return !!item.flags[name];
  }

  function categoriesFor(item) {
    var c = String(item.debugCategory || "").toLowerCase();
    var id = String(item.id || "").toLowerCase();
    var haystack = c + " " + id;
    var categories = [];
    function add(name) { if (categories.indexOf(name) < 0) categories.push(name); }
    if (/quest/.test(haystack) || flag(item, "quest") || /polarstation.*ticket/.test(id)) add("quest");
    if (/combat/.test(c) || /gun|rifle|pistol|shotgun|spear|sword|weapon|bullet|ammo/.test(id)) add("combat");
    if (/sanity|meat|mushroom/.test(c) || /food|fruit|meat|drink|alcohol|whisky|coca|chocolate|ration/.test(id)) add("provisions");
    if (/fame|trophy|treasure|painting|pendulum/.test(c) || flag(item, "fameItem") || /treasure|painting|idol|jewel|gem|tusk|horn|pelt/.test(id)) add("treasure");
    if (/butterfl/.test(c) || item.collectionItem || /collection|anthropological|butterfl/.test(id)) add("collection");
    if (/magic|tomepage/.test(c) || /tomepage|moonstone|crystalball|wadjet|bloodcrown|portal/.test(id)) add("occult");
    if (/haggle/.test(c) || /abacus|marbles|trinket/.test(id)) add("trade");
    if (flag(item, "animalLoot") || /egg-|baby-|animal|insect|fish|shell|feather|paw/.test(haystack)) add("specimen");
    if (/travel|utility|science|map|zones/.test(c) || /firstaid|rope|torch|dynamite|machete|climbing|camp|flare|binocular|sextant|telescope|balloon|snowshoe/.test(id)) add("supplies");
    if (!categories.length) add("other");
    return categories;
  }

  function isBaseItem(item) {
    return item.mod == null || item.mod === "base";
  }

  function isFound(id) {
    var main = game();
    var found = main && main.mainMenu && main.mainMenu.itemsFound;
    return !!(found && found.indexOf(id) >= 0);
  }

  function getItems() {
    var source = window.config && config.items ? Object.keys(config.items).map(function (key) {
      return config.items[key];
    }) : [];
    var seen = {};
    return source.filter(function (item) {
      if (!item || !item.id || seen[item.id] || item.isAbstract || item.metaItem) return false;
      if (String(item.id).indexOf("it-") !== 0) return false;
      seen[item.id] = true;
      return true;
    }).map(function (item) {
      var fallback = readableFallback(item.id);
      var nameKey = inferredNameKey(item);
      var nameEn = translatedName(nameKey, "en", fallback);
      var nameZh = translatedName(nameKey, "zh", nameEn);
      var categories = categoriesFor(item);
      return {
        id: item.id,
        nameEn: nameEn,
        nameZh: nameZh,
        sprite: item.sprite || "it_misc_placeholder.png",
        categories: categories,
        risk: categories.indexOf("quest") >= 0 || item.losable === false,
        collectionItem: item.collectionItem || null,
        noWeight: !!item.noWeight,
        maxStack: item.maxStack == null ? 10 : item.maxStack,
        base: isBaseItem(item),
        conf: item
      };
    }).sort(function (a, b) {
      return a.nameEn.localeCompare(b.nameEn);
    });
  }

  function runtimeMaxStack(item) {
    var main = game();
    var existing = main.party.inv.getItemsById(item.id);
    if (existing && existing.length && existing[0].getMaxStack) return Math.max(1, Math.floor(existing[0].getMaxStack()));
    var raw = item.maxStack == null ? 10 : item.maxStack;
    var parsed = main.party.parseBonus ? main.party.parseBonus(raw) : Number(raw);
    return Math.max(1, Math.floor(Number(parsed) || 1));
  }

  function occupiedStacks(inv) {
    return inv.items.filter(function (entry) {
      return entry && entry.amount > 0;
    }).length;
  }

  function normalPreflight(item, amount) {
    var main = game();
    var inv = main.party.inv;
    var maxStack = runtimeMaxStack(item);
    var stacks = inv.getItemsById(item.id) || [];
    var free = stacks.reduce(function (sum, stack) {
      var stackMax = stack.getMaxStack ? stack.getMaxStack() : maxStack;
      return sum + Math.max(0, stackMax - stack.amount);
    }, 0);
    var newStacks = Math.ceil(Math.max(0, amount - free) / maxStack);
    var occupied = occupiedStacks(inv);
    var capacity = main.party.getCapacity();
    var finalCapacity = capacity + (item.noWeight ? newStacks : 0);
    return {
      ok: occupied + newStacks <= finalCapacity,
      occupied: occupied,
      capacity: capacity,
      requiredStacks: newStacks,
      maxStack: maxStack
    };
  }

  function collectionPreflight(item) {
    var main = game();
    var parentId = item.collectionItem;
    var parentExisting = main.party.inv.getItemsById(parentId);
    if (parentExisting && parentExisting.length) return { ok: true, occupied: occupiedStacks(main.party.inv), capacity: main.party.getCapacity(), requiredStacks: 0 };
    var parent = state.items.filter(function (candidate) { return candidate.id === parentId; })[0];
    if (!parent) return { ok: false, reason: ui("找不到集合容器配置", "Collection container is unavailable") };
    return normalPreflight(parent, 1);
  }

  function addItem(item, amount) {
    var main = game();
    if (!safeToChange()) {
      showStatus(ui("当前处于事件、战斗、交易或非探索状态，未添加物品。", "Items cannot be added during an event, combat, trade, or outside an expedition."), "error");
      return;
    }
    var check = item.collectionItem ? collectionPreflight(item) : normalPreflight(item, amount);
    if (!check.ok) {
      showStatus(check.reason || ui(
        "背包无法完整容纳本次数量：当前 " + check.occupied + "/" + check.capacity + " 栈，需要新增 " + check.requiredStacks + " 栈。未添加任何物品。",
        "The full request will not fit: " + check.occupied + "/" + check.capacity + " stacks, " + check.requiredStacks + " new stack(s) required. Nothing was added."
      ), "error");
      return;
    }
    try {
      if (item.collectionItem) {
        for (var i = 0; i < amount; i += 1) main.party.inv.changeItemCount(item.id, 1);
      } else {
        main.party.inv.changeItemCount(item.id, amount);
      }
      showStatus(ui("已添加 ", "Added ") + amount + " × " + ui(item.nameZh, item.nameEn), "success");
      refreshSummary();
      renderGrid();
    } catch (error) {
      showStatus(ui("添加失败：", "Add failed: ") + error.message, "error");
      log(error.stack || error.message);
    }
  }

  function addFunds() {
    var main = game();
    var input = document.getElementById("tce-ah-funds-input");
    var amount = Number(input.value);
    if (!safeToChange()) {
      showStatus(ui("当前状态不能增加金币。", "Funds cannot be added in the current state."), "error");
      return;
    }
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      showStatus(ui("请输入大于 0 的整数。", "Enter a positive whole number."), "error");
      return;
    }
    var current = Number(main.party.funds) || 0;
    var next = current + amount;
    if (!Number.isSafeInteger(next) || next > SAFE_FUNDS_MAX) {
      showStatus(ui("超过 MOD 安全上限，未增加金币。最多还可增加：", "MOD safe limit exceeded. Nothing was added. Maximum remaining: ") + Math.max(0, SAFE_FUNDS_MAX - current), "error");
      return;
    }
    main.party.funds = next;
    main.party.isInventoryChangedSinceSave = true;
    if (main.notifications && main.notifications.addNotify) main.notifications.addNotify({ funds: amount });
    showStatus(ui("已增加金币：", "Funds added: ") + amount, "success");
    refreshSummary();
  }

  function entityFlag(entity, name) {
    if (!entity || entity.flags == null) return false;
    if (typeof entity.flags === "string") {
      return entity.flags.split(/\s+/).some(function (entry) {
        return entry.replace(/^[+-]/, "") === name && entry.charAt(0) !== "-";
      });
    }
    return !!entity.flags[name];
  }

  function ensureLocalAltarUnwarpGuard() {
    var main = game();
    if (!main || !main.unwarpWorld || main.__tceAhOriginalUnwarpWorld) return;
    var original = main.unwarpWorld;
    main.__tceAhOriginalUnwarpWorld = original;
    main.unwarpWorld = function () {
      if (main.worldStack && main.worldStack.length <= 1 && entityFlag(main.party, "tceLocalCorruptedShrine")) {
        if (main.party.setFlags) main.party.setFlags("-tceLocalCorruptedShrine");
        else if (main.party.flags) main.party.flags.tceLocalCorruptedShrine = false;
        main.party.isInventoryChangedSinceSave = true;
        return false;
      }
      return original.apply(main, arguments);
    };
  }

  function locationBiomeFlag(location, name) {
    var main = game();
    var tile = main && main.world && location ? main.world.getTile(location.pos) : null;
    return !!(tile && tile.biome && entityFlag(tile.biome, name));
  }

  function distanceFromParty(location) {
    var main = game();
    if (!main || !main.party || !main.party.pos || !location || !location.pos) return Number.MAX_VALUE;
    if (location.pos.dist) return location.pos.dist(main.party.pos);
    var dx = Number(location.pos.x) - Number(main.party.pos.x);
    var dy = Number(location.pos.y) - Number(main.party.pos.y);
    return Math.sqrt(dx * dx + dy * dy);
  }

  function closestLocation(predicate) {
    var main = game();
    if (!main || !main.world || !main.world.getLocations) return null;
    return main.world.getLocations().filter(predicate).sort(function (a, b) {
      return distanceFromParty(a) - distanceFromParty(b);
    })[0] || null;
  }

  function applyLocationFlags(location, expression) {
    var main = game();
    var applied = main.doRandEvent({ setLocationFlags: expression }, {
      world: main.world,
      pos: location.pos,
      location: location,
      silent: true
    });
    if (!applied) throw new Error("The game rejected a location flag event.");
  }

  function revealAssistedLocation(location) {
    var main = game();
    if (main && main.exped && main.exped.revealTileRadius) {
      main.exped.revealTileRadius(location.pos, 1, { centerCam: false, farVisible: true, visible: false });
    }
  }

  function replaceWithCorruptedAltar(location) {
    var main = game();
    ensureLocalAltarUnwarpGuard();
    var beforeTile = main.world.getTile(location.pos);
    if (!beforeTile || beforeTile.location !== location) throw new Error("The selected shrine is no longer present.");
    var marked = main.doRandEvent({ setPartyFlags: "+tceLocalCorruptedShrine" }, {
      world: main.world,
      pos: main.party.pos,
      silent: true
    });
    if (!marked) throw new Error("The game rejected the local shrine marker.");
    try {
      var replaced = main.doRandEvent({
        replaceLocations: { old: location.id, "new": "loc-altar-corrupted", range: 0 }
      }, {
        world: main.world,
        pos: location.pos,
        location: location,
        silent: true
      });
      var afterTile = main.world.getTile(location.pos);
      if (!replaced || !afterTile || !afterTile.location || afterTile.location.id !== "loc-altar-corrupted") {
        throw new Error("The game did not complete the shrine replacement.");
      }
      return afterTile.location;
    } catch (error) {
      if (main.party.setFlags) main.party.setFlags("-tceLocalCorruptedShrine");
      else if (main.party.flags) main.party.flags.tceLocalCorruptedShrine = false;
      throw error;
    }
  }

  function checked(id) {
    var element = document.getElementById(id);
    return !!(element && element.checked);
  }

  function eventPreflight() {
    var main = game();
    var request = {
      yeti: checked("tce-ah-event-yeti"),
      beast: checked("tce-ah-event-beast"),
      battleTiger: checked("tce-ah-event-battle-tiger"),
      spiderOpening: checked("tce-ah-event-spider-opening"),
      corruptedShrine: checked("tce-ah-event-corrupted-shrine"),
      corruptWarp: checked("tce-ah-event-corrupt-warp")
    };
    request.beast = request.beast || request.battleTiger;
    var count = Object.keys(request).filter(function (key) { return request[key]; }).length;
    if (!count) return { ok: false, reason: ui("请至少勾选一项事件辅助。", "Select at least one event assistance option.") };
    if (!safeToChange()) return { ok: false, reason: ui("当前处于事件、战斗、交易、传送或非探索状态，未作修改。", "Nothing changed during an event, combat, trade, warp, or outside an expedition.") };
    if (request.corruptWarp && count > 1) {
      return { ok: false, reason: ui("“直接进入腐化世界”会立即切换地图，请单独勾选并执行。", "Direct corrupted-world travel changes maps immediately; select and apply it by itself.") };
    }

    var targets = {};
    if (request.yeti) {
      if (entityFlag(main.party, "yetiEncountered")) {
        return { ok: false, reason: ui("本次探险已经触发过雪人事件；游戏逻辑不允许同一局再次触发。", "The yeti event already occurred this expedition and cannot normally trigger twice.") };
      }
      targets.yeti = closestLocation(function (location) {
        return location.id === "loc-cave" && !entityFlag(location, "explored") && locationBiomeFlag(location, "arctic");
      });
      if (!targets.yeti) {
        return { ok: false, reason: ui("当前地图没有可安全改造的未探索北极洞穴，未作修改。", "No unvisited Arctic cave can be safely converted on this map. Nothing changed.") };
      }
    }

    if (request.beast) {
      targets.beast = closestLocation(function (location) {
        return entityFlag(location, "village") && entityFlag(location, "inhabited") && !entityFlag(location, "angry") &&
          (!request.battleTiger || !locationBiomeFlag(location, "arctic"));
      });
      if (!targets.beast) {
        return { ok: false, reason: request.battleTiger ?
          ui("当前地图没有可用于战虎的非北极友好村庄，未作修改。", "No friendly non-Arctic village is available for the battle tiger. Nothing changed.") :
          ui("当前地图没有可安全改造的友好村庄，未作修改。", "No friendly village can be safely converted on this map. Nothing changed.") };
      }
    }

    if (request.spiderOpening) {
      targets.spider = closestLocation(function (location) {
        return location.id === "loc-monsterDen-giantSpiders" && !entityFlag(location, "explored");
      });
      if (!targets.spider) {
        return { ok: false, reason: ui("当前地图没有未探索的巨蛛巢，未作修改。", "No unvisited giant-spider den exists on this map. Nothing changed.") };
      }
    }

    if (request.corruptedShrine) {
      targets.corruptedShrine = closestLocation(function (location) {
        return entityFlag(location, "shrine") && !entityFlag(location, "explored") && !entityFlag(location, "looted");
      });
      if (!targets.corruptedShrine) {
        return { ok: false, reason: ui("当前地图没有可转换的未探索神殿，未作修改。", "No unvisited shrine can be converted on this map. Nothing changed.") };
      }
    }

    if (request.corruptWarp && entityFlag(main.world, "corrupted")) {
      return { ok: false, reason: ui("当前已经在腐化世界中。", "The party is already in the corrupted world.") };
    }
    return { ok: true, request: request, targets: targets };
  }

  function applyEventAssistance() {
    var main = game();
    var check = eventPreflight();
    if (!check.ok) {
      showStatus(check.reason, "error");
      return;
    }
    try {
      var changed = [];
      if (check.request.yeti) {
        applyLocationFlags(check.targets.yeti,
          "+caveTypeSet +caveTypeYeti -caveTypeCorpses -caveTypeOpening -caveTypePaintings -caveTypeMushrooms -caveTypeMummy -caveTypeTeleport -caveTypeGhostsQuest -caveTypeMonsterDenGiantSpiders");
        revealAssistedLocation(check.targets.yeti);
        changed.push(ui("雪人洞穴", "yeti cave"));
      }
      if (check.request.beast) {
        var beastFlags = "+beastMaster";
        if (check.request.battleTiger) beastFlags += " +beastSet +beastSpecial_2 -beastNormal -beastSpecial_1";
        applyLocationFlags(check.targets.beast, beastFlags);
        revealAssistedLocation(check.targets.beast);
        changed.push(check.request.battleTiger ? ui("驯兽师村庄（战虎）", "beast-master village (battle tiger)") : ui("驯兽师村庄", "beast-master village"));
      }
      if (check.request.spiderOpening) {
        applyLocationFlags(check.targets.spider, "+opening -explored");
        revealAssistedLocation(check.targets.spider);
        changed.push(ui("巨蛛巢腐化入口", "corrupted entrance in the giant-spider den"));
      }
      if (check.request.corruptedShrine) {
        var corruptedAltar = replaceWithCorruptedAltar(check.targets.corruptedShrine);
        revealAssistedLocation(corruptedAltar);
        changed.push(ui("下一座神殿→腐化祭坛", "next shrine → corrupted altar"));
      }
      if (check.request.corruptWarp) {
        showToast(ui("正在通过游戏原生传送进入腐化世界……", "Entering the corrupted world through the native warp flow…"));
        var warped = main.doRandEvent({ setPartyStatus: "+portalReturn", warpWorld: "wd-warped-corrupted" }, {
          world: main.world,
          pos: main.party.pos,
          silent: true
        });
        if (!warped) throw new Error("The game rejected the warp event.");
        closePanel();
        return;
      }
      main.party.isInventoryChangedSinceSave = true;
      showStatus(ui("已准备：", "Prepared: ") + changed.join(ui("、", ", ")) + ui("。目标地点已显示在地图上；请按正常流程前往并完成事件。", ". The target is revealed; visit it and complete the normal event flow."), "success");
      renderGrid();
    } catch (error) {
      showStatus(ui("事件辅助执行失败：", "Event assistance failed: ") + error.message, "error");
      log(error.stack || error.message);
    }
  }

  function renderEventPanel() {
    state.root.classList.add("tce-ah-events");
    state.grid.innerHTML = "\
<div class='tce-ah-event-panel'>\
  <div class='tce-ah-event-note'>" + ui("只改造当局已有且兼容的地点；先完整检查，任一目标缺失则全部不执行。地点准备好后仍需按正常流程探索、战斗或招募。", "Only compatible locations already present in this expedition are converted. All targets are checked first; if one is missing, nothing is applied. You still explore, fight, or recruit normally.") + "</div>\
  <label class='tce-ah-event-row'><input id='tce-ah-event-yeti' type='checkbox'><span><strong>Yeti Cave</strong><small>" + ui("雪人洞穴 · 仅未探索的北极普通洞穴；同一局只能触发一次", "Unvisited ordinary Arctic cave only; once per expedition") + "</small></span></label>\
  <label class='tce-ah-event-row'><input id='tce-ah-event-beast' type='checkbox'><span><strong>Beast Master Village</strong><small>" + ui("驯兽师村庄 · 改造最近的友好、有人居住的村庄", "Converts the nearest friendly inhabited village") + "</small></span></label>\
  <label class='tce-ah-event-row'><input id='tce-ah-event-battle-tiger' type='checkbox'><span><strong>Battle Tiger</strong><small>" + ui("战虎招募 · 自动包含驯兽师；需要非北极村庄及 15 枚动物牙齿", "Includes Beast Master; requires a non-Arctic village and 15 animal teeth") + "</small></span></label>\
  <label class='tce-ah-event-row'><input id='tce-ah-event-spider-opening' type='checkbox'><span><strong>Corrupted Entrance</strong><small>" + ui("腐化入口 · 仅让当局未探索的巨蛛巢必定出现入口", "Makes an existing unvisited giant-spider den contain the entrance") + "</small></span></label>\
  <label class='tce-ah-event-row'><input id='tce-ah-event-corrupted-shrine' type='checkbox'><span><strong>Next Shrine → Corrupted Altar</strong><small>" + ui("下一座神殿变为腐化祭坛 · 转换最近的未探索神殿并显示位置", "Converts and reveals the nearest unvisited shrine") + "</small></span></label>\
  <label class='tce-ah-event-row advanced'><input id='tce-ah-event-corrupt-warp' type='checkbox'><span><strong>Direct Corrupted-World Travel</strong><small>" + ui("高级：单独使用，立即走游戏原生传送；不在普通地图硬塞腐化祭坛", "Advanced: use alone; immediately invokes the native warp and never injects an altar into a normal world") + "</small></span></label>\
  <button id='tce-ah-apply-events' class='tce-ah-event-apply'>" + ui("应用所选事件辅助", "Apply selected event assistance") + "</button>\
</div>";
    document.getElementById("tce-ah-apply-events").addEventListener("click", applyEventAssistance);
    document.getElementById("tce-ah-page").textContent = "";
    document.getElementById("tce-ah-prev").disabled = true;
    document.getElementById("tce-ah-next").disabled = true;
  }

  function filteredItems() {
    var query = state.query.toLowerCase();
    return state.items.filter(function (item) {
      var categoryMatch = state.category === "all" ||
        (state.category === "achievement" ? item.base : item.categories.indexOf(state.category) >= 0);
      var queryMatch = !query || item.nameEn.toLowerCase().indexOf(query) >= 0 || item.nameZh.toLowerCase().indexOf(query) >= 0 || item.id.toLowerCase().indexOf(query) >= 0;
      return categoryMatch && queryMatch;
    });
  }

  function renderSprite(canvas, item) {
    var main = game();
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    try {
      var sprite = main.r.img.getSprite(item.sprite);
      if (!sprite || !sprite.img) return;
      var scale = Math.min((canvas.width - 8) / sprite.size.w, (canvas.height - 8) / sprite.size.h);
      var width = Math.max(1, Math.floor(sprite.size.w * scale));
      var height = Math.max(1, Math.floor(sprite.size.h * scale));
      ctx.drawImage(sprite.img, sprite.pos.x, sprite.pos.y, sprite.size.w, sprite.size.h,
        Math.floor((canvas.width - width) / 2), Math.floor((canvas.height - height) / 2), width, height);
    } catch (error) {
      log("Sprite render failed for " + item.id + ": " + error.message);
    }
  }

  function renderGrid() {
    if (!state.grid) return;
    if (state.category === "events") {
      renderEventPanel();
      return;
    }
    state.root.classList.remove("tce-ah-events");
    var items = filteredItems();
    var pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    state.page = Math.max(0, Math.min(state.page, pages - 1));
    var pageItems = items.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    state.grid.innerHTML = "";
    pageItems.forEach(function (item) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "tce-ah-item" + (item.risk ? " risk" : "") +
        (state.category === "achievement" && isFound(item.id) ? " found" : "");
      card.title = (item.risk ? ui("剧情/不可丢弃风险：", "Story/non-losable risk: ") : "") + item.nameEn + " / " + item.nameZh + "\n" + item.id +
        "\n" + ui("左键 +1；右键 +10", "Left +1; right +10");
      var icon = document.createElement("canvas");
      icon.width = 50;
      icon.height = 42;
      var name = document.createElement("span");
      name.className = "tce-ah-item-names";
      var nameEn = document.createElement("span");
      nameEn.className = "tce-ah-name-en";
      nameEn.textContent = item.nameEn;
      var nameZh = document.createElement("span");
      nameZh.className = "tce-ah-name-zh";
      nameZh.textContent = item.nameZh;
      name.appendChild(nameEn);
      name.appendChild(nameZh);
      card.appendChild(icon);
      card.appendChild(name);
      card.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        addItem(item, 1);
      });
      card.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        event.stopPropagation();
        addItem(item, 10);
      });
      state.grid.appendChild(card);
      window.requestAnimationFrame(function () { renderSprite(icon, item); });
    });
    document.getElementById("tce-ah-page").textContent = (state.page + 1) + " / " + pages + "  (" + items.length + ")";
    document.getElementById("tce-ah-prev").disabled = state.page <= 0;
    document.getElementById("tce-ah-next").disabled = state.page >= pages - 1;
  }

  function refreshSummary() {
    var main = game();
    if (!main || !main.party) return;
    var occupied = occupiedStacks(main.party.inv);
    var capacity = main.party.getCapacity();
    if (state.capacityInfo) state.capacityInfo.textContent = ui("背包栈位：", "Inventory stacks: ") + occupied + " / " + capacity;
    if (state.fundsInfo) state.fundsInfo.textContent = ui("当前金币：", "Current funds: ") + main.party.funds +
      "  ·  " + ui("MOD 安全上限：", "MOD safe limit: ") + SAFE_FUNDS_MAX;
  }

  function setCategory(category) {
    state.category = category;
    state.page = 0;
    Array.prototype.forEach.call(document.querySelectorAll(".tce-ah-category"), function (button) {
      button.classList.toggle("active", button.getAttribute("data-category") === category);
    });
    renderGrid();
    showStatus(category === "events" ?
      ui("勾选后点击应用；缺少兼容地点时不会修改本局。", "Select options and apply; if a compatible location is missing, the expedition is not modified.") :
      ui("左键添加 1 件，右键添加 10 件。剧情物品可能改变事件流程。", "Left-click adds 1; right-click adds 10. Story items may change event flow."), "info");
  }

  function renderCategories() {
    var sidebar = state.root.querySelector(".tce-ah-sidebar");
    sidebar.innerHTML = "";
    var available = { all: true, achievement: state.items.some(function (item) { return item.base; }), events: true };
    state.items.forEach(function (item) {
      item.categories.forEach(function (category) { available[category] = true; });
    });
    if (!available[state.category]) state.category = "all";
    CATEGORY_DEFS.forEach(function (entry) {
      if (!available[entry[0]]) return;
      var button = document.createElement("button");
      button.type = "button";
      button.className = "tce-ah-category" + (entry[0] === state.category ? " active" : "");
      button.setAttribute("data-category", entry[0]);
      button.textContent = ui(entry[1], entry[2]);
      button.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        setCategory(entry[0]);
      });
      sidebar.appendChild(button);
    });
  }

  function closePanel() {
    state.open = false;
    if (state.root) state.root.classList.add("hidden");
    if (state.root && state.root.contains(document.activeElement)) document.activeElement.blur();
  }

  function openPanel() {
    if (!activeExpedition()) {
      showToast(ui("请在队伍登陆并开始探索后按 F8。", "Press F8 after the party has landed and the expedition has started."));
      return;
    }
    if (!state.root) buildPanel();
    state.items = getItems();
    renderCategories();
    state.open = true;
    state.root.classList.remove("hidden");
    state.page = 0;
    refreshSummary();
    renderGrid();
    showStatus(state.category === "events" ?
      ui("勾选后点击应用；缺少兼容地点时不会修改本局。", "Select options and apply; if a compatible location is missing, the expedition is not modified.") :
      ui("左键添加 1 件，右键添加 10 件。剧情物品可能改变事件流程。", "Left-click adds 1; right-click adds 10. Story items may change event flow."), "info");
  }

  function showToast(message) {
    var toast = document.getElementById("tce-ah-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "tce-ah-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toast._timer);
    toast._timer = window.setTimeout(function () { toast.classList.remove("show"); }, 2500);
  }

  function buildPanel() {
    var style = document.createElement("style");
    style.textContent = "\
#tce-ah-root{position:fixed;top:7vh;right:7vw;bottom:7vh;left:7vw;z-index:100000;background:#17130f;color:#f3e6c8;border:3px solid #b48a4c;box-shadow:0 0 0 3px #332516,0 12px 48px #000;font-family:Arial,sans-serif;display:flex;flex-direction:column;user-select:none}\
#tce-ah-root.hidden{display:none}.tce-ah-header{display:flex;align-items:center;gap:10px;padding:7px 11px;background:#2c2116;border-bottom:2px solid #7c5c31}.tce-ah-header h2{font-size:17px;margin:0;flex:1}.tce-ah-close{font-size:20px;background:#6c2d24;color:white;border:1px solid #d39b74;width:31px;height:27px}\
.tce-ah-body{display:flex;min-height:0;flex:1}.tce-ah-sidebar{width:132px;padding:6px;background:#211a13;border-right:2px solid #594329;overflow:auto}.tce-ah-category{display:block;width:100%;margin:0 0 4px;padding:5px 6px;background:#3a2d20;color:#ead9b7;border:1px solid #60492e;text-align:left;font-size:12px}.tce-ah-category.active{background:#9b6d32;color:#fff;border-color:#e5be73}\
.tce-ah-main{display:flex;flex-direction:column;min-width:0;flex:1;padding:8px}.tce-ah-controls{display:flex;gap:7px;align-items:center;margin-bottom:6px}.tce-ah-controls input{background:#f1e8d7;color:#17130f;border:2px solid #8a6738;padding:5px;font-size:13px}.tce-ah-search{flex:1}.tce-ah-funds{width:112px}.tce-ah-action{padding:5px 10px;background:#6b4b27;color:#fff;border:1px solid #d4a960}\
.tce-ah-summary{display:flex;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:5px;color:#dbc89f}.tce-ah-grid{display:grid;grid-template-columns:repeat(5,minmax(82px,1fr));grid-template-rows:repeat(4,minmax(72px,1fr));gap:5px;min-height:0;flex:1}.tce-ah-item{min-width:0;background:#30271d;color:#f5ead3;border:1px solid #6e5737;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2px;overflow:hidden}.tce-ah-item:hover{border-color:#e3bd73;background:#493820}.tce-ah-item.risk{border-color:#b86245}.tce-ah-item.found .tce-ah-item-names{color:#62d477}.tce-ah-item canvas{width:50px;height:42px;image-rendering:pixelated}.tce-ah-item-names,.tce-ah-item-names span{display:block;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}.tce-ah-name-en{font-size:11px;line-height:14px}.tce-ah-name-zh{font-size:11px;line-height:14px}\
.tce-ah-events .tce-ah-controls,.tce-ah-events .tce-ah-summary{display:none}.tce-ah-events .tce-ah-grid{display:block;overflow:auto}.tce-ah-events #tce-ah-prev,.tce-ah-events #tce-ah-next,.tce-ah-events #tce-ah-page{display:none}.tce-ah-event-panel{max-width:720px;margin:2px auto;padding:8px}.tce-ah-event-note{padding:8px 10px;margin-bottom:8px;background:#292117;border-left:3px solid #c2944d;color:#e3d0a9;font-size:12px;line-height:17px}.tce-ah-event-row{display:flex;gap:10px;align-items:center;padding:8px 10px;margin:5px 0;background:#30271d;border:1px solid #6e5737;cursor:pointer}.tce-ah-event-row:hover{border-color:#d0a15c}.tce-ah-event-row.advanced{border-color:#9a4f43;background:#35221d}.tce-ah-event-row input{width:17px;height:17px;flex:0 0 auto}.tce-ah-event-row span,.tce-ah-event-row strong,.tce-ah-event-row small{display:block}.tce-ah-event-row strong{font-size:13px;color:#f5ead3}.tce-ah-event-row small{margin-top:2px;font-size:11px;color:#ccb994}.tce-ah-event-apply{display:block;margin:10px auto 0;padding:7px 18px;background:#85602f;color:#fff;border:1px solid #e2b968;font-weight:bold}\
.tce-ah-footer{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:8px}.tce-ah-footer button{padding:5px 13px;background:#4a3824;color:#fff;border:1px solid #9b7948}.tce-ah-status{min-height:18px;flex:1;font-size:13px}.tce-ah-status.error{color:#ff8a76}.tce-ah-status.success{color:#65d98c}.tce-ah-status.info{color:#e7cf9c}#tce-ah-toast{position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:100001;background:#21170f;color:#fff0c9;border:2px solid #c5954d;padding:10px 18px;opacity:0;pointer-events:none;transition:opacity .15s}#tce-ah-toast.show{opacity:1}\
";
    // Auto-fit like a text-wrapping table: grow rows instead of clipping labels.
    // Use older Chromium-compatible CSS for the game's bundled Electron.
    style.textContent += "\n" + [
      "#tce-ah-root{top:3vh;bottom:auto;left:3vw;right:3vw;width:auto;max-height:94vh;font-size:15px;overflow:auto;box-sizing:border-box}",
      "#tce-ah-root *{box-sizing:border-box}",
      "#tce-ah-root button,#tce-ah-root input{font-family:inherit;font-size:inherit;line-height:1.4}",
      "#tce-ah-root .tce-ah-header{flex-shrink:0;flex-wrap:wrap;padding:10px 14px}",
      "#tce-ah-root .tce-ah-header h2{font-size:1.2em;line-height:1.4;min-width:0;overflow-wrap:break-word}",
      "#tce-ah-root .tce-ah-close{height:auto;min-height:32px;flex-shrink:0}",
      "#tce-ah-root .tce-ah-body{flex:0 0 auto;min-height:0}",
      "#tce-ah-root .tce-ah-sidebar{width:14em;max-width:22%;flex-shrink:0;padding:8px}",
      "#tce-ah-root .tce-ah-category{white-space:normal;overflow-wrap:break-word;padding:8px;line-height:1.45}",
      "#tce-ah-root .tce-ah-main{padding:10px;overflow-x:auto}",
      "#tce-ah-root .tce-ah-controls{flex-wrap:wrap;flex-shrink:0}",
      "#tce-ah-root .tce-ah-search{min-width:10em;width:10em}",
      "#tce-ah-root .tce-ah-funds{width:8em;max-width:100%}",
      "#tce-ah-root .tce-ah-summary{flex-wrap:wrap;font-size:1em;line-height:1.5;overflow-wrap:break-word}",
      "#tce-ah-root .tce-ah-grid{grid-template-columns:repeat(5,minmax(105px,1fr));grid-template-rows:repeat(5,minmax(112px,auto));grid-auto-rows:minmax(112px,auto);gap:8px;flex:0 0 auto;min-width:557px}",
      "#tce-ah-root .tce-ah-item{padding:8px 5px;overflow:visible;justify-content:flex-start;min-height:112px}",
      "#tce-ah-root .tce-ah-item canvas{width:60px;height:50px;flex-shrink:0;margin-bottom:5px}",
      "#tce-ah-root .tce-ah-item-names,#tce-ah-root .tce-ah-item-names span{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:break-word;word-wrap:break-word;text-align:center;font-size:1em;line-height:1.4}",
      "#tce-ah-root .tce-ah-footer{flex-wrap:wrap;flex-shrink:0;line-height:1.5;padding-bottom:6px}",
      "#tce-ah-root .tce-ah-status{font-size:1em;flex:1 1 220px;overflow-wrap:break-word}",
      "#tce-ah-root .tce-ah-event-note,#tce-ah-root .tce-ah-event-row strong,#tce-ah-root .tce-ah-event-row small{font-size:1em;line-height:1.5;white-space:normal;overflow-wrap:break-word}",
      "#tce-ah-root.tce-ah-events .tce-ah-grid{min-width:0;overflow:visible}",
      "#tce-ah-root button:disabled{opacity:.45;cursor:default}",
      "#tce-ah-root input:focus,#tce-ah-root button:focus{outline:2px solid #e5be73;outline-offset:1px}",
      "@media(min-width:1600px){#tce-ah-root{font-size:17px;left:5vw;right:5vw}.tce-ah-item{min-height:130px}}",
      "@media(max-width:900px){#tce-ah-root{font-size:14px;left:1vw;right:1vw}#tce-ah-root .tce-ah-sidebar{width:10em;max-width:20%}}"
    ].join("\n");
    document.head.appendChild(style);

    var root = document.createElement("div");
    root.id = "tce-ah-root";
    root.className = "hidden";
    root.innerHTML = "\
<div class='tce-ah-header'><h2>" + ui("奇妙探险队 · 成就辅助本地 MOD", "Curious Expedition · Local Achievement Helper") + "</h2><span>F8</span><button class='tce-ah-close' title='Close'>×</button></div>\
<div class='tce-ah-body'><nav class='tce-ah-sidebar'></nav><main class='tce-ah-main'>\
<div class='tce-ah-controls'><input id='tce-ah-search' class='tce-ah-search' type='search' placeholder='" + ui("搜索名称或内部 ID", "Search name or internal ID") + "'><input id='tce-ah-funds-input' class='tce-ah-funds' type='number' min='1' step='1' value='1000' aria-label='fund amount'><button id='tce-ah-add-funds' class='tce-ah-action'>" + ui("增加金币", "Add funds") + "</button></div>\
<div class='tce-ah-summary'><span id='tce-ah-capacity'></span><span id='tce-ah-funds-info'></span></div><div id='tce-ah-grid' class='tce-ah-grid'></div>\
<div class='tce-ah-footer'><div id='tce-ah-status' class='tce-ah-status info'></div><button id='tce-ah-prev'>◀</button><span id='tce-ah-page'></span><button id='tce-ah-next'>▶</button></div>\
</main></div>";
    document.body.appendChild(root);
    state.root = root;
    state.grid = document.getElementById("tce-ah-grid");
    state.status = document.getElementById("tce-ah-status");
    state.fundsInfo = document.getElementById("tce-ah-funds-info");
    state.capacityInfo = document.getElementById("tce-ah-capacity");

    root.querySelector(".tce-ah-close").addEventListener("click", closePanel);
    document.getElementById("tce-ah-search").addEventListener("input", function (event) {
      state.query = event.target.value || "";
      state.page = 0;
      renderGrid();
    });
    document.getElementById("tce-ah-add-funds").addEventListener("click", addFunds);
    document.getElementById("tce-ah-prev").addEventListener("click", function () { state.page -= 1; renderGrid(); });
    document.getElementById("tce-ah-next").addEventListener("click", function () { state.page += 1; renderGrid(); });
    root.addEventListener("contextmenu", function (event) { event.preventDefault(); event.stopPropagation(); });
    ["keydown", "keypress", "keyup", "mousedown", "mouseup", "click", "wheel"].forEach(function (type) {
      root.addEventListener(type, function (event) { event.stopPropagation(); });
    });
  }

  document.addEventListener("keydown", function (event) {
    if (!modEnabled()) { if (state.open) closePanel(); return; }
    var key = event.key || "";
    if (key === "F8" || event.which === 119 || event.keyCode === 119) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (state.open) closePanel(); else openPanel();
    } else if (state.open && (key === "Escape" || event.which === 27)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePanel();
    }
  }, true);

  // The game's document-level jQuery keyboard handlers run in the bubble phase.
  // Keep native editing inside our controls; isolate keys even outside the panel.
  ["keydown", "keypress", "keyup"].forEach(function (type) {
    document.addEventListener(type, function (event) {
      if (!state.open || !modEnabled()) return;
      // Leave OS/window shortcuts available.
      if (event.altKey || event.metaKey) return;
      var inside = state.root && state.root.contains(event.target);
      if (inside) return; // Root consumes bubbling events, preserving input defaults.
      event.stopImmediatePropagation();
      if (!event.ctrlKey) event.preventDefault();
    }, true);
  });
  window.addEventListener("blur", closePanel);

  window.setInterval(function () {
    ensureLocalAltarUnwarpGuard();
    if (!state.open) return;
    if (!activeExpedition()) {
      closePanel();
      return;
    }
    refreshSummary();
  }, 250);

  log("loader ready; waiting for an active expedition");
  function modEnabled() {
    var main = game();
    var mods = main && main.modding;
    return !!(mods && mods.enabled && mods.enabledMods && mods.enabledMods[MOD_ID] &&
      mods.mods && mods.mods.some(function (mod) { return mod.id === MOD_ID && !mod.invalid; }));
  }
}());
