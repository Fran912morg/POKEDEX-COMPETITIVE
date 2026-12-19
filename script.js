const POKEAPI_URL = 'https://pokeapi.co/api/v2/pokemon?limit=1025';
const searchInput = document.getElementById('pokemonSearch');
const pokemonList = document.getElementById('pokemonList');
const pokemonModal = document.getElementById('pokemonModal');
const modalContent = document.getElementById('modalContent');
const themeToggle = document.getElementById('themeToggle');

let allPokemons = [];
// Se pone en true recién cuando terminaron de cargar TAMBIÉN las Megas y
// formas alternativas (loadVariantForms), no solo los ~1025 Pokémon base.
let pokemonDataReady = false;
let filteredPokemons = [];
let selectedPokemon = null;

// En vez de mantener una lista fija de nombres (que se desactualiza cada vez que
// sale un juego nuevo con más megas), la buscamos dinámicamente: pedimos el listado
// completo de la API y nos quedamos con los que terminan en "-mega", "-mega-x" o "-mega-y".
const TOTAL_BASE_POKEMON = 1025;
const POKEAPI_FULL_LIST_URL = 'https://pokeapi.co/api/v2/pokemon?limit=2000';
const MEGA_NAME_PATTERN = /^(.*)-mega(-x|-y|-z)?$/i;

// Formas regionales conocidas: si el sufijo del nombre coincide con una de estas,
// se antepone el gentilicio (ej: "raichu-alola" -> "Alolan Raichu")
const REGION_LABELS = {
    alola: 'Alolan',
    galar: 'Galarian',
    hisui: 'Hisuian',
    paldea: 'Paldean'
};

// Traducciones puntuales de algunos descriptores de forma comunes
const DESCRIPTOR_LABELS = {
    gmax: 'Gigantamax'
};

const typeLabels = {
    bug: 'Bug',
    dark: 'Dark',
    dragon: 'Dragon',
    electric: 'Electric',
    fairy: 'Fairy',
    fighting: 'Fighting',
    fire: 'Fire',
    flying: 'Flying',
    ghost: 'Ghost',
    grass: 'Grass',
    ground: 'Ground',
    ice: 'Ice',
    normal: 'Normal',
    poison: 'Poison',
    psychic: 'Psychic',
    rock: 'Rock',
    steel: 'Steel',
    water: 'Water'
};

const statLabels = {
    hp: 'HP',
    attack: 'Attack',
    defense: 'Defense',
    'special-attack': 'Sp. Atk',
    'special-defense': 'Sp. Def',
    speed: 'Speed'
};

function formatId(id) {
    return `#${String(id).padStart(3, '0')}`;
}

function capitalize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function translateType(type) {
    return typeLabels[type] || capitalize(type);
}

function translateStatName(name) {
    return statLabels[name] || capitalize(name);
}

// Pide los datos de una habilidad (nombre + descripción) directo en inglés.
// La PokeAPI siempre tiene la versión "en", así que no hace falta traducir.
async function fetchAbilityInfo(abilityRef) {
    try {
        const response = await fetch(abilityRef.url);
        const ability = await response.json();

        const englishName = ability.names.find((entry) => entry.language.name === 'en');
        const name = englishName ? englishName.name : capitalizeWords(abilityRef.name);

        const englishEffect = ability.effect_entries.find((entry) => entry.language.name === 'en');
        const description = englishEffect
            ? (englishEffect.short_effect || englishEffect.effect)
            : 'No description available.';

        return { name, description, isHidden: abilityRef.isHidden };
    } catch (error) {
        return { name: capitalizeWords(abilityRef.name), description: 'No description available.', isHidden: abilityRef.isHidden };
    }
}

function formatHeight(height) {
    return `${(height / 10).toFixed(1)} m`;
}

function formatWeight(weight) {
    return `${(weight / 10).toFixed(1)} kg`;
}

function capitalizeWords(value) {
    return value.split('-').map(capitalize).join(' ');
}

// Convierte "charizard-mega-x" -> "Mega Charizard X"
// "tatsugiri-curly-mega" -> "Mega Tatsugiri Curly"
// "venusaur-mega" -> "Mega Venusaur"
function formatMegaName(slug) {
    const match = slug.match(MEGA_NAME_PATTERN);
    if (!match) {
        return capitalizeWords(slug);
    }
    const base = capitalizeWords(match[1]);
    const suffix = match[2] ? ` ${match[2].slice(1).toUpperCase()}` : '';
    return `Mega ${base}${suffix}`;
}

function formatFormDescriptor(text) {
    return text
        .split('-')
        .map((word) => DESCRIPTOR_LABELS[word] || capitalize(word))
        .join(' ');
}

// Convierte "raichu-alola" -> "Alolan Raichu"
// "darmanitan-galar-zen" -> "Galarian Darmanitan (Zen)"
// "deoxys-speed" -> "Deoxys (Speed)"
// "rotom-heat" -> "Rotom (Heat)"
function formatVariantName(pokemon, speciesSlug) {
    const slug = pokemon.name;
    const baseName = capitalizeWords(speciesSlug);

    if (!slug.startsWith(`${speciesSlug}-`)) {
        return capitalizeWords(slug);
    }

    const remainder = slug.slice(speciesSlug.length + 1);
    const parts = remainder.split('-');
    const regionKey = parts[0];

    if (REGION_LABELS[regionKey]) {
        const rest = parts.slice(1).join('-');
        const label = `${REGION_LABELS[regionKey]} ${baseName}`;
        return rest ? `${label} (${formatFormDescriptor(rest)})` : label;
    }

    return `${baseName} (${formatFormDescriptor(remainder)})`;
}

// Orden cronológico de los juegos de PokeAPI (version groups). Sirve para
// quedarse con el dato del juego más reciente en el que el Pokémon tiene el
// movimiento. Los juegos que no estén en la lista se consideran más nuevos.
const VERSION_GROUP_ORDER = [
    'red-blue', 'yellow', 'gold-silver', 'crystal', 'ruby-sapphire', 'emerald',
    'firered-leafgreen', 'diamond-pearl', 'platinum', 'heartgold-soulsilver',
    'black-white', 'colosseum', 'xd', 'black-2-white-2', 'x-y',
    'omega-ruby-alpha-sapphire', 'sun-moon', 'ultra-sun-ultra-moon',
    'lets-go-pikachu-lets-go-eevee', 'sword-shield', 'the-isle-of-armor',
    'the-crown-tundra', 'brilliant-diamond-and-shining-pearl', 'legends-arceus',
    'scarlet-violet', 'the-teal-mask', 'the-indigo-disk'
];

function versionGroupRank(name) {
    const index = VERSION_GROUP_ORDER.indexOf(name);
    return index === -1 ? 999 : index;
}

// Devuelve cómo aprende el Pokémon un movimiento: [['level-up', 12], ['train', 0], ...].
//  - Nivel / MT / huevo / tutor: del juego principal más reciente donde aparece.
//  - 'train': PokeAPI tiene el juego Pokémon Champions, donde los movimientos se
//    enseñan desde el menú de entrenamiento. Se agrega aparte, para que no tape
//    cómo se aprende el movimiento en los juegos principales.
const CHAMPIONS_VERSION_GROUP = 'champions';

function pickLatestLearnInfo(details) {
    if (!details || details.length === 0) return [];

    const mainDetails = details.filter((d) => d.version_group.name !== CHAMPIONS_VERSION_GROUP);
    const inChampions = details.some((d) => d.version_group.name === CHAMPIONS_VERSION_GROUP);

    const seen = new Set();
    const methods = [];
    const addMethod = (method, level) => {
        const key = `${method}-${level}`;
        if (!seen.has(key)) {
            seen.add(key);
            methods.push([method, level]);
        }
    };

    if (mainDetails.length > 0) {
        const bestRank = Math.max(...mainDetails.map((d) => versionGroupRank(d.version_group.name)));
        mainDetails
            .filter((d) => versionGroupRank(d.version_group.name) === bestRank)
            .forEach((d) => {
                const method = d.move_learn_method.name;
                addMethod(method, method === 'level-up' ? d.level_learned_at : 0);
            });
    }

    if (inChampions) addMethod('train', 0);

    return methods;
}

function mapPokemonData(pokemon, overrides = {}) {
    return {
        id: formatId(pokemon.id),
        apiId: pokemon.id,
        slug: pokemon.name,
        name: capitalize(pokemon.name),
        types: (pokemon.types || []).map((typeInfo) => translateType(typeInfo.type.name)).join(' / '),
        typeSlugs: (pokemon.types || []).map((typeInfo) => typeInfo.type.name),
        image: pokemon.sprites.other['official-artwork'].front_default || pokemon.sprites.front_default,
        shinyImage: (pokemon.sprites.other['official-artwork'] && pokemon.sprites.other['official-artwork'].front_shiny)
            || pokemon.sprites.front_shiny
            || pokemon.sprites.other['official-artwork'].front_default
            || pokemon.sprites.front_default,
        height: formatHeight(pokemon.height),
        weight: formatWeight(pokemon.weight),
        stats: (pokemon.stats || []).map((stat) => ({
            name: stat.stat.name,
            value: stat.base_stat
        })),
        abilities: (pokemon.abilities || []).map((entry) => ({
            name: entry.ability.name,
            url: entry.ability.url,
            isHidden: entry.is_hidden
        })),
        moves: (pokemon.moves || [])
            .map((entry) => ({
                name: entry.move.name,
                url: entry.move.url,
                learn: pickLatestLearnInfo(entry.version_group_details)
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        speciesUrl: pokemon.species.url,
        speciesSlug: pokemon.species.name,
        isMega: false,
        ...overrides
    };
}

async function loadVariantForms() {
    // 1) Traemos el listado completo de nombres (liviano, sin stats todavía)
    const listResponse = await fetch(POKEAPI_FULL_LIST_URL);
    const listData = await listResponse.json();

    // 2) Separamos las variantes (id > 1025) en megas y "otras formas"
    const megaEntries = [];
    const otherFormEntries = [];

    listData.results.forEach((entry) => {
        const idMatch = entry.url.match(/\/pokemon\/(\d+)\/?$/);
        const numericId = idMatch ? Number(idMatch[1]) : null;

        if (numericId === null || numericId <= TOTAL_BASE_POKEMON) {
            return; // ya está en la lista base, no es una variante
        }

        if (MEGA_NAME_PATTERN.test(entry.name)) {
            megaEntries.push(entry);
        } else {
            otherFormEntries.push(entry);
        }
    });

    // 3) Pedimos el detalle completo de cada una
    const [megaResults, otherFormResults] = await Promise.all([
        Promise.allSettled(megaEntries.map((entry) => fetch(entry.url).then((res) => res.json()))),
        Promise.allSettled(otherFormEntries.map((entry) => fetch(entry.url).then((res) => res.json())))
    ]);

    // Algunas formas nuevas (p. ej. los Mega Z de Pokémon Legends: Z-A, como
    // Mega Garchomp Z, Mega Lucario Z o Mega Absol Z) todavía no tienen su
    // movimientos/habilidades cargados en PokeAPI: llegan como arrays vacíos.
    // Si eso pasa, usamos los de la especie base — en el juego una Mega
    // Evolución puede usar cualquier movimiento que aprenda el Pokémon base.
    function withBaseSpeciesFallback(pokemon, overrides) {
        const mapped = mapPokemonData(pokemon, overrides);
        const speciesId = getSpeciesIdFromUrl(pokemon.species.url);
        const basePokemon = speciesId !== null
            ? allPokemons.find((p) => p.id === formatId(speciesId) && !p.isMega && !p.isVariant)
            : null;

        if (basePokemon) {
            if (mapped.moves.length === 0) mapped.moves = basePokemon.moves;
            if (mapped.abilities.length === 0) mapped.abilities = basePokemon.abilities;
            if (mapped.stats.every((stat) => !stat.value)) mapped.stats = basePokemon.stats;
            if (mapped.typeSlugs.length === 0) {
                mapped.typeSlugs = basePokemon.typeSlugs;
                mapped.types = basePokemon.types;
            }
        }

        return mapped;
    }

    const megaPokemons = megaResults
        .filter((result) => result.status === 'fulfilled')
        .map((result) => {
            const pokemon = result.value;
            const speciesId = getSpeciesIdFromUrl(pokemon.species.url);

            const mega = withBaseSpeciesFallback(pokemon, {
                id: speciesId !== null ? formatId(speciesId) : formatId(pokemon.id),
                name: formatMegaName(pokemon.name),
                isMega: true
            });

            // Mega Tatsugiri tiene la habilidad Special Order (+1 Atq. Esp. al
            // entrar). PokeAPI todavía no la trae, así que si falta, la
            // ponemos nosotros en lugar de las de Tatsugiri normal.
            if (isMegaTatsugiri(mega) && !mega.abilities.some((a) => a.name === 'special-order')) {
                mega.abilities = [{
                    name: 'special-order',
                    url: 'https://pokeapi.co/api/v2/ability/special-order/',
                    isHidden: false
                }];
            }

            return mega;
        });

    const otherFormPokemons = otherFormResults
        .filter((result) => result.status === 'fulfilled')
        .map((result) => {
            const pokemon = result.value;
            const speciesSlug = pokemon.species.name;
            const speciesId = getSpeciesIdFromUrl(pokemon.species.url);

            return withBaseSpeciesFallback(pokemon, {
                id: speciesId !== null ? formatId(speciesId) : formatId(pokemon.id),
                name: formatVariantName(pokemon, speciesSlug),
                isVariant: true
            });
        });

    allPokemons = allPokemons.concat(megaPokemons, otherFormPokemons);
}

// ===== Special-case Pokémon PokeAPI doesn't fully support yet =====
// Eternal Flower Floette and its Mega Evolution are brand-new (Legends: Z-A /
// Pokémon Champions) content: PokeAPI knows the entries exist but hasn't
// backfilled their movepool/ability/stat data, so the normal fetch pipeline
// either comes back empty or silently drops them. We hardcode them here with
// their real, verified numbers so they always show up correctly regardless of
// what PokeAPI's live data looks like on a given day.
function buildMoveRefs(slugs) {
    return slugs
        .map((slug) => ({ name: slug, url: `https://pokeapi.co/api/v2/move/${slug}/` }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

const FLOETTE_ETERNAL_MOVES = buildMoveRefs([
    'light-of-ruin', 'moonblast', 'dazzling-gleam', 'psychic', 'psyshock', 'calm-mind',
    'wish', 'aromatherapy', 'energy-ball', 'grass-knot', 'giga-drain', 'shadow-ball',
    'mystical-fire', 'thunderbolt', 'ice-beam', 'trick', 'trick-room', 'light-screen',
    'reflect', 'protect', 'substitute', 'helping-hand', 'follow-me', 'terrain-pulse',
    'misty-terrain', 'psychic-terrain'
]);

function buildFloetteEternalPokemon() {
    return {
        id: formatId(670),
        apiId: 10061,
        name: 'Floette (Eternal)',
        types: translateType('fairy'),
        typeSlugs: ['fairy'],
        image: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/10061.png',
        shinyImage: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/10061.png',
        height: formatHeight(2),
        weight: formatWeight(9),
        stats: [
            { name: 'hp', value: 74 },
            { name: 'attack', value: 65 },
            { name: 'defense', value: 67 },
            { name: 'special-attack', value: 125 },
            { name: 'special-defense', value: 128 },
            { name: 'speed', value: 92 }
        ],
        abilities: [
            { name: 'flower-veil', url: 'https://pokeapi.co/api/v2/ability/flower-veil/', isHidden: false },
            { name: 'symbiosis', url: 'https://pokeapi.co/api/v2/ability/symbiosis/', isHidden: true }
        ],
        moves: FLOETTE_ETERNAL_MOVES,
        speciesUrl: 'https://pokeapi.co/api/v2/pokemon-species/670/',
        speciesSlug: 'floette',
        slug: 'floette-eternal',
        // La Floette de la Flor Eterna no evoluciona a Florges, así que es una
        // forma final aunque la cadena evolutiva de la especie diga que no.
        alwaysFinal: true,
        isMega: false,
        isVariant: true
    };
}

function buildMegaFloettePokemon() {
    return {
        id: formatId(670),
        apiId: 10999901, // apiId propio para no chocar con ningún Pokémon real
        name: 'Mega Floette (Eternal)',
        types: translateType('fairy'),
        typeSlugs: ['fairy'],
        image: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/10061.png',
        shinyImage: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/10061.png',
        height: formatHeight(2),
        weight: formatWeight(1008),
        stats: [
            { name: 'hp', value: 74 },
            { name: 'attack', value: 85 },
            { name: 'defense', value: 87 },
            { name: 'special-attack', value: 155 },
            { name: 'special-defense', value: 148 },
            { name: 'speed', value: 102 }
        ],
        abilities: [
            { name: 'fairy-aura', url: 'https://pokeapi.co/api/v2/ability/fairy-aura/', isHidden: false }
        ],
        moves: FLOETTE_ETERNAL_MOVES,
        speciesUrl: 'https://pokeapi.co/api/v2/pokemon-species/670/',
        speciesSlug: 'floette',
        slug: 'floette-eternal-mega',
        alwaysFinal: true,
        isMega: true,
        isVariant: false
    };
}

// Saca cualquier "Floette (Eternal Flower)"/"Mega Floette" que haya llegado
// (incompleto) por la carga normal, y pone en su lugar las versiones fijas
// de arriba, para que nunca falten y nunca tengan datos a medias.
function addSpecialCasePokemons() {
    allPokemons = allPokemons.filter((p) => {
        const isFloetteEternalOrMega = p.id === formatId(670) && (p.isMega || /eternal/i.test(p.name));
        return !isFloetteEternalOrMega;
    });
    allPokemons.push(buildFloetteEternalPokemon(), buildMegaFloettePokemon());
}

async function loadPokemons() {
    pokemonList.innerHTML = '<p class="empty-state">Loading Pokémon...</p>';

    try {
        const response = await fetch(POKEAPI_URL);
        const data = await response.json();

        const pokemonDetails = await Promise.all(
            data.results.map((pokemon) => fetch(pokemon.url).then((res) => res.json()))
        );

        allPokemons = pokemonDetails.map((pokemon) => mapPokemonData(pokemon));

        await loadVariantForms();
        addSpecialCasePokemons();
        pokemonDataReady = true;

        renderPokemons();
        // Si el usuario ya estaba parado en Dex → Popular Sets mientras esto
        // cargaba, refrescamos esa lista ahora que allPokemons está completo
        // (antes se quedaba mostrando "Loading Pokémon..." para siempre).
        renderPopularSetsList();
        // Mismo motivo para el selector de sets de la calculadora de daño: si el
        // usuario eligió un Pokémon antes de que terminara de cargar todo,
        // buildPopularSetsIndex() todavía devolvía {} y el selector quedaba en
        // "No curated sets yet" aunque sí hubiera sets para ese Pokémon.
        renderDamageCalc();
    } catch (error) {
        pokemonList.innerHTML = '<p class="empty-state">Failed to load Pokémon.</p>';
    }
}

function getStat(pokemon, statName) {
    const stat = pokemon.stats.find((s) => s.name === statName);
    return stat ? stat.value : null;
}

// Saca el número de pokédex directo de la URL de la especie (ej: ".../pokemon-species/386/" -> 386)
// Es más confiable que comparar nombres, porque la "forma por defecto" de algunas especies
// (Deoxys, Giratina, Shaymin, Wormadam, etc.) no se llama igual que la especie en sí.
function getSpeciesIdFromUrl(url) {
    const match = url.match(/\/pokemon-species\/(\d+)\/?$/);
    return match ? Number(match[1]) : null;
}

function parseSearchQuery(raw) {
    const text = raw.trim().toLowerCase();

    if (text === '') {
        return { mode: 'normal', term: '' };
    }

    if (text === 'vel' || text === 'velocidad') {
        return { mode: 'speed-table' };
    }

    const match = text.match(/^(?:vel|velocidad)\s*:?\s*(\d+)$/);
    if (match) {
        return { mode: 'speed-exact', value: Number(match[1]) };
    }

    return { mode: 'normal', term: text };
}

// Filtro por habilidad: se activa al tocar una habilidad en la ficha de un
// Pokémon. Se combina con la búsqueda de texto y se quita con la "✕" del aviso.
let abilityFilter = null; // { slug, label }

function hasAbility(pokemon, slug) {
    return pokemon.abilities.some((ability) => ability.name === slug);
}

function updateAbilityFilterBanner(count) {
    let banner = document.getElementById('abilityFilterBanner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'abilityFilterBanner';
        banner.className = 'ability-filter-banner hidden';
        pokemonList.parentNode.insertBefore(banner, pokemonList);
        banner.addEventListener('click', (event) => {
            if (event.target.closest('[data-clear-ability-filter]')) {
                clearAbilityFilter();
            }
        });
    }

    if (!abilityFilter) {
        banner.classList.add('hidden');
        banner.innerHTML = '';
        return;
    }

    banner.classList.remove('hidden');
    banner.innerHTML = `
        <span>Pokémon with <strong>${abilityFilter.label}</strong> · ${count} found</span>
        <button type="button" data-clear-ability-filter aria-label="Clear ability filter">✕ Clear</button>
    `;
}

function applyAbilityFilter(slug, label) {
    abilityFilter = { slug, label };
    closeModal();

    // La ficha se puede abrir desde otras solapas (Comparator, Damage Calc):
    // siempre se muestra el resultado en la Pokédex.
    const pokedexTab = document.querySelector('.tab-btn[data-tab="pokedex"]');
    if (pokedexTab) pokedexTab.click();

    searchInput.value = '';
    renderPokemons('');
    window.scrollTo({ top: 0 });
}

function clearAbilityFilter() {
    abilityFilter = null;
    renderPokemons(searchInput.value);
}

// Función 1: decide QUÉ mostrar según lo que escribiste en la barra
function renderPokemons(filter = '') {
    const query = parseSearchQuery(filter);

    if (query.mode === 'speed-table') {
        filteredPokemons = [...allPokemons]
            .filter((pokemon) => !abilityFilter || hasAbility(pokemon, abilityFilter.slug))
            .sort((a, b) => getStat(b, 'speed') - getStat(a, 'speed'));
        updateAbilityFilterBanner(filteredPokemons.length);
        renderSpeedTable(filteredPokemons);
        return;
    }

    if (query.mode === 'speed-exact') {
        filteredPokemons = allPokemons.filter(
            (pokemon) => getStat(pokemon, 'speed') === query.value
        );
    } else {
        const normalizedFilter = query.term;
        filteredPokemons = allPokemons.filter((pokemon) => {
            const searchableText = `${pokemon.id} ${pokemon.name} ${pokemon.types}`.toLowerCase();
            return searchableText.includes(normalizedFilter);
        });
    }

    if (abilityFilter) {
        filteredPokemons = filteredPokemons.filter((pokemon) => hasAbility(pokemon, abilityFilter.slug));
    }
    updateAbilityFilterBanner(filteredPokemons.length);

    renderPokemonGrid(filteredPokemons);
}

// Función 2: pinta la grilla de cards
function renderPokemonGrid(list) {
    pokemonList.innerHTML = '';

    if (list.length === 0) {
        pokemonList.innerHTML = '<p class="empty-state">No results found.</p>';
        return;
    }

    const fragment = document.createDocumentFragment();

    list.forEach((pokemon) => {
        const card = document.createElement('button');
        card.className = 'pokemon-card';
        card.type = 'button';
        card.innerHTML = `
            <span class="pokemon-id">${pokemon.id}</span>
            <img src="${pokemon.image}" alt="${pokemon.name}" loading="lazy" />
            <h2>${pokemon.name}</h2>
            <div class="types">${pokemon.types}</div>
            <p>${pokemon.height} · ${pokemon.weight}</p>
        `;
        card.addEventListener('click', () => openPokemonModal(pokemon));
        fragment.appendChild(card);
    });

    pokemonList.appendChild(fragment);
}

// Calcula el puesto de cada pokémon en la lista (ya ordenada por velocidad).
// Si dos comparten la misma velocidad, comparten también el mismo puesto.
function computeRanks(list) {
    const ranks = [];
    let currentRank = 0;
    let previousSpeed = null;

    list.forEach((pokemon, index) => {
        const speed = getStat(pokemon, 'speed');
        if (speed !== previousSpeed) {
            currentRank = index + 1;
            previousSpeed = speed;
        }
        ranks.push(currentRank);
    });

    return ranks;
}

// Calcula el puesto "real" de cada Pokémon dentro del ranking COMPLETO de velocidad
// (no del subconjunto que se esté mostrando en pantalla). Así, cuando se busca por
// nombre o por un valor puntual de velocidad, el puesto que se muestra es el mismo
// que tendría en la tabla completa, en vez de volver a arrancar en 1 porque el
// subconjunto filtrado es más chico.
function getGlobalSpeedRanks() {
    const sortedBySpeed = [...allPokemons].sort((a, b) => getStat(b, 'speed') - getStat(a, 'speed'));
    const ranks = computeRanks(sortedBySpeed);

    const rankByPokemon = new Map();
    sortedBySpeed.forEach((pokemon, index) => {
        rankByPokemon.set(pokemon, ranks[index]);
    });

    return rankByPokemon;
}

// Función 3: pinta la tabla de velocidades. Recibe el contenedor donde dibujarla
// para poder reutilizarla tanto en el buscador principal ("vel 102") como en la
// solapa dedicada de Velocidad.
// options.rankByPokemon: si se pasa, se usa para mostrar el puesto real (ver
// getGlobalSpeedRanks). Si no se pasa, el puesto se calcula sobre la propia lista
// (comportamiento original, correcto cuando la lista ya es la tabla completa).
// options.highlight: Set opcional de Pokémon a resaltar (ej: los que coincidieron
// con una búsqueda por nombre).
function renderSpeedTable(list, container = pokemonList, options = {}) {
    container.innerHTML = '';

    if (list.length === 0) {
        container.innerHTML = '<p class="empty-state">No results found.</p>';
        return;
    }

    const { rankByPokemon = null, highlight = null } = options;
    const ranks = rankByPokemon
        ? list.map((pokemon) => rankByPokemon.get(pokemon))
        : computeRanks(list);

    const table = document.createElement('table');
    table.className = 'speed-table';
    table.innerHTML = `
        <thead>
            <tr>
                <th>Rank</th>
                <th>Name</th>
                <th>Speed</th>
            </tr>
        </thead>
        <tbody>
            ${list.map((pokemon, index) => `
                <tr data-id="${pokemon.id}" class="${highlight && highlight.has(pokemon) ? 'speed-row-match' : ''}">
                    <td>${ranks[index]}</td>
                    <td>${pokemon.name}</td>
                    <td>${getStat(pokemon, 'speed')}</td>
                </tr>
            `).join('')}
        </tbody>
    `;

    table.querySelectorAll('tbody tr').forEach((row, index) => {
        row.addEventListener('click', () => openPokemonModal(list[index]));
    });

    container.appendChild(table);
}

// ===== Solapa de Velocidad =====
// Sin filtro: top completo ordenado de mayor a menor velocidad.
// Con un número: todos los Pokémon que comparten esa velocidad exacta.
// Con un nombre (ej: "garchomp"): busca ese Pokémon y muestra su puesto real,
// junto con todos los que empatan con él en velocidad.
const speedSearchInput = document.getElementById('speedSearch');
const speedList = document.getElementById('speedList');

function renderSpeedTab(filter = '') {
    const text = filter.trim();
    const rankByPokemon = getGlobalSpeedRanks();

    let list;
    let highlight = null;

    if (text === '') {
        list = [...allPokemons].sort((a, b) => getStat(b, 'speed') - getStat(a, 'speed'));
    } else if (/^\d+$/.test(text)) {
        // Búsqueda por velocidad exacta
        const value = Number(text);
        list = allPokemons
            .filter((pokemon) => getStat(pokemon, 'speed') === value)
            .sort((a, b) => a.apiId - b.apiId);
    } else {
        // Búsqueda por nombre: encontramos los Pokémon que matchean el nombre y
        // armamos la lista con TODOS los que comparten su velocidad (empates incluidos).
        const normalized = text.toLowerCase();
        const nameMatches = allPokemons.filter((pokemon) => pokemon.name.toLowerCase().includes(normalized));

        if (nameMatches.length === 0) {
            renderSpeedTable([], speedList);
            return;
        }

        const speedValues = new Set(nameMatches.map((pokemon) => getStat(pokemon, 'speed')));
        highlight = new Set(nameMatches);

        list = allPokemons
            .filter((pokemon) => speedValues.has(getStat(pokemon, 'speed')))
            .sort((a, b) => {
                const speedDiff = getStat(b, 'speed') - getStat(a, 'speed');
                return speedDiff !== 0 ? speedDiff : a.apiId - b.apiId;
            });
    }

    renderSpeedTable(list, speedList, { rankByPokemon, highlight });
}

speedSearchInput.addEventListener('input', (event) => {
    renderSpeedTab(event.target.value);
});

async function openPokemonModal(pokemon) {
    movesView.token += 1; // corta la carga de movimientos de la vista anterior
    selectedPokemon = pokemon;
    pokemonModal.classList.remove('hidden');
    pokemonModal.setAttribute('aria-hidden', 'false');
    modalContent.innerHTML = '<p class="empty-state">Loading details...</p>';

    try {
        const abilitiesInfo = await Promise.all(pokemon.abilities.map(fetchAbilityInfo));
        const totalStats = pokemon.stats.reduce((sum, stat) => sum + stat.value, 0);
        const hasShiny = Boolean(pokemon.shinyImage) && pokemon.shinyImage !== pokemon.image;

        modalContent.innerHTML = `
            <div class="modal-visual">
                <img id="modalPokemonImage" src="${pokemon.image}" alt="${pokemon.name}" />
                <button
                    type="button"
                    class="shiny-toggle"
                    data-shiny-toggle
                    data-normal-src="${pokemon.image}"
                    data-shiny-src="${pokemon.shinyImage || pokemon.image}"
                    aria-pressed="false"
                    ${hasShiny ? '' : 'disabled'}
                    title="${hasShiny ? 'View shiny form' : 'No shiny sprite available'}"
                >✨</button>
            </div>
            <div class="modal-info">
                <div class="modal-header-row">
                    <h2 id="modalTitle">${pokemon.name}</h2>
                    <span class="modal-id">${pokemon.id}</span>
                </div>
                <div class="types">${pokemon.types}</div>
                <div class="ability-box">
                    <span class="label">Abilities</span>
                    <div class="ability-list">
                        ${abilitiesInfo.map((info, abilityIndex) => `
                            <span class="ability-btn" tabindex="0" role="button" data-ability="${pokemon.abilities[abilityIndex].name}" data-ability-label="${info.name}">
                                ${info.name}${info.isHidden ? ' (Hidden)' : ''}
                                <span class="ability-tooltip">${info.description}<em class="ability-tooltip-hint">Click to list every Pokémon with this ability</em></span>
                            </span>
                        `).join('')}
                    </div>
                </div>
                <div class="stat-total-row">
                    <span>Total stats: <strong>${totalStats}</strong></span>
                </div>
                <div class="stat-list">
                    ${pokemon.stats.map((stat) => `
                        <div class="stat-row">
                            <span>${translateStatName(stat.name)}</span>
                            <div class="stat-bar">
                                <div class="stat-fill" style="width: ${Math.min(stat.value, 100)}%"></div>
                            </div>
                            <strong>${stat.value}</strong>
                        </div>
                    `).join('')}
                </div>
                <button type="button" class="modal-moves-btn" data-open-moves>View learnable moves (${pokemon.moves.length})</button>
                <div class="modal-nav">
                    <button class="modal-nav-button" type="button" data-nav="prev">← Previous</button>
                    <button class="modal-nav-button" type="button" data-nav="next">Next →</button>
                </div>
            </div>
        `;
    } catch (error) {
        modalContent.innerHTML = '<p class="empty-state">Failed to load details.</p>';
    }
}

// ===== Vista "Learnable moves" dentro de la ficha del Pokémon =====
// Muestra todos los movimientos que el Pokémon puede aprender, con buscador y
// filtros por tipo, categoría y potencia. Los datos de cada movimiento (tipo,
// categoría, potencia, precisión) se piden a PokeAPI y se guardan en
// moveDataCache, el mismo caché que usa la calculadora de daño.
const movesView = {
    pokemon: null,
    moves: [],          // movimientos del Pokémon + huevos heredados de su preevolución
    term: '',
    type: '',
    category: '',
    learnMethod: '',
    minPower: '',
    maxPower: '',
    sortKey: 'name',
    sortDir: 1,
    openMove: null,     // movimiento con el submenú de descripción abierto
    failedMove: null,   // movimiento cuyo detalle no se pudo cargar
    total: 0,
    done: 0,
    token: 0,
    renderQueued: false
};

const MOVE_CATEGORY_LABELS = { physical: 'Physical', special: 'Special', status: 'Status' };

// ----- Cómo se aprende cada movimiento (nivel / MT / huevo / tutor) -----
const LEARN_METHOD_LABELS = {
    'level-up': 'Level-up',
    machine: 'TM',
    egg: 'Egg move',
    tutor: 'Tutor',
    train: 'Train'
};

const LEARN_METHOD_TITLES = {
    'level-up': 'Learned by leveling up',
    machine: 'Taught with a TM (technical machine)',
    egg: 'Inherited from the parents (egg move)',
    tutor: 'Taught by a move tutor',
    train: 'Taught via the training menu in Pokémon Champions',
    reminder: 'Taught by the Move Reminder'
};

function learnMethodGroup(method) {
    return LEARN_METHOD_LABELS[method] ? method : 'other';
}

// Etiqueta corta de una vía de aprendizaje: "Lv. 12", "TM", "Egg move"...
function learnChipHtml([method, level]) {
    const group = learnMethodGroup(method);
    let label;
    if (method === 'level-up') {
        label = level > 1 ? `Lv. ${level}` : (level === 1 ? 'Lv. 1' : 'On evolution');
    } else {
        label = LEARN_METHOD_LABELS[method] || capitalizeWords(method);
    }
    const title = LEARN_METHOD_TITLES[method] || '';
    return `<span class="mv-learn mv-learn-${group}" title="${title}">${label}</span>`;
}

// Valor para ordenar: primero los de nivel (por nivel), después MT, huevo, tutor.
function learnSortValue(learn) {
    if (!learn || learn.length === 0) return 9999;
    const order = { machine: 1000, egg: 1100, tutor: 1200, train: 1250 };
    return Math.min(...learn.map(([method, level]) => (
        method === 'level-up' ? level : (order[method] || 1300)
    )));
}

function movesViewTypeOptions() {
    return Object.keys(TYPE_CHART)
        .map((type) => `<option value="${type}">${translateType(type)}</option>`)
        .join('');
}

// En los juegos recientes PokeAPI anota los movimientos huevo solo en la primera
// etapa de la línea evolutiva (Litten), no en Incineroar. Para mostrarlos igual,
// se heredan de las preevoluciones: devuelve la lista de movimientos del Pokémon
// con el huevo agregado donde corresponde, y suma los huevos que Incineroar no
// tenía listados.
function withInheritedEggMoves(pokemon) {
    const ancestors = [];
    let species = EVOLVES_FROM[pokemon.speciesSlug];
    while (species && ancestors.length < 5) {
        ancestors.push(species);
        species = EVOLVES_FROM[species];
    }
    if (ancestors.length === 0) return pokemon.moves;

    const eggRefs = new Map();
    ancestors.forEach((ancestor) => {
        const base = allPokemons.find((p) => p.speciesSlug === ancestor && !p.isMega);
        if (!base) return;
        base.moves.forEach((move) => {
            if ((move.learn || []).some(([method]) => method === 'egg')) {
                eggRefs.set(move.name, move);
            }
        });
    });
    if (eggRefs.size === 0) return pokemon.moves;

    const merged = pokemon.moves.map((move) => {
        const learn = move.learn || [];
        if (eggRefs.has(move.name) && !learn.some(([method]) => method === 'egg')) {
            return { ...move, learn: [...learn, ['egg', 0]] };
        }
        return move;
    });

    const own = new Set(pokemon.moves.map((move) => move.name));
    eggRefs.forEach((move, name) => {
        if (!own.has(name)) merged.push({ name, url: move.url, learn: [['egg', 0]] });
    });

    return merged.sort((a, b) => a.name.localeCompare(b.name));
}

function openMovesView(pokemon) {
    Object.assign(movesView, {
        pokemon,
        term: '',
        type: '',
        category: '',
        learnMethod: '',
        minPower: '',
        maxPower: '',
        sortKey: 'name',
        sortDir: 1,
        openMove: null,
        failedMove: null,
        moves: pokemon.moves,
        total: pokemon.moves.length,
        done: 0,
        renderQueued: false
    });
    movesView.token += 1;
    const token = movesView.token;

    modalContent.innerHTML = `
        <div class="modal-moves-view">
            <div class="mv-header">
                <button type="button" class="mv-back" data-moves-back>← Back to details</button>
                <h2>${pokemon.name} — Learnable moves</h2>
                <img class="mv-sprite" src="${pokemon.image}" alt="${pokemon.name}" />
            </div>

            <div class="mv-filters">
                <input type="text" class="mv-search" placeholder="Search a move..." data-moves-filter="term" />
                <select data-moves-filter="type" aria-label="Filter by type">
                    <option value="">All types</option>
                    ${movesViewTypeOptions()}
                </select>
                <select data-moves-filter="category" aria-label="Filter by category">
                    <option value="">All categories</option>
                    <option value="physical">Physical</option>
                    <option value="special">Special</option>
                    <option value="status">Status</option>
                </select>
                <select data-moves-filter="learnMethod" aria-label="Filter by how it is learned">
                    <option value="">Any learn method</option>
                    <option value="level-up">Level-up</option>
                    <option value="machine">TM</option>
                    <option value="egg">Egg move</option>
                    <option value="tutor">Tutor</option>
                    <option value="train">Train (Pokémon Champions)</option>
                </select>
                <div class="mv-power">
                    <span>Power</span>
                    <input type="number" min="0" max="300" placeholder="Min" data-moves-filter="minPower" aria-label="Minimum power" />
                    <span>–</span>
                    <input type="number" min="0" max="300" placeholder="Max" data-moves-filter="maxPower" aria-label="Maximum power" />
                </div>
                <button type="button" class="mv-reset" data-moves-reset>Clear filters</button>
            </div>

            <div class="mv-status">
                <span data-moves-count></span>
                <span class="mv-hint">Click a move to see what it does</span>
                <span data-moves-progress></span>
            </div>

            <div class="mv-table-wrap">
                <table class="mv-table">
                    <thead>
                        <tr>
                            <th data-moves-sort="name">Move</th>
                            <th data-moves-sort="learn">How it's learned</th>
                            <th data-moves-sort="type">Type</th>
                            <th data-moves-sort="category">Category</th>
                            <th data-moves-sort="power" class="num">Power</th>
                            <th data-moves-sort="accuracy" class="num">Acc.</th>
                        </tr>
                    </thead>
                    <tbody data-moves-body></tbody>
                </table>
            </div>
        </div>
    `;

    renderMovesViewRows();

    // Las cadenas evolutivas se cargan al abrir la página; si todavía no
    // terminaron, se espera y recién ahí se arma la lista con los huevos.
    ensureEvolutionDataLoaded().then(() => {
        if (movesView.token !== token) return;
        movesView.moves = withInheritedEggMoves(pokemon);
        movesView.total = movesView.moves.length;
        renderMovesViewRows();
        loadMovesViewData(token);
    });
}

async function loadMovesViewData(token) {
    const pokemon = movesView.pokemon;
    const queue = movesView.moves.filter((move) => !moveDataCache[move.name]);
    movesView.done = movesView.total - queue.length;

    const worker = async () => {
        while (queue.length > 0 && movesView.token === token) {
            const move = queue.shift();
            await getMoveData(move.name, move.url);
            movesView.done += 1;
            scheduleMovesViewRender(token);
        }
    };

    await Promise.all(Array.from({ length: 8 }, worker));

    if (movesView.token === token) {
        movesView.done = movesView.total;
        renderMovesViewRows();
    }
}

// Vuelve a dibujar como máximo ~6 veces por segundo mientras llegan datos.
function scheduleMovesViewRender(token) {
    if (movesView.renderQueued) return;
    movesView.renderQueued = true;
    setTimeout(() => {
        movesView.renderQueued = false;
        if (movesView.token === token) renderMovesViewRows();
    }, 160);
}

function movesViewPowerCell(data) {
    if (data.power !== null && data.power !== undefined) return data.power;
    return data.category === 'status' ? '—' : 'Varies';
}

// Submenú con la descripción completa de un movimiento. Usa el mismo detalle
// que la Dex (fetchMoveDetail) y comparte su caché, así que si ya se vio en la
// Dex o en otro Pokémon aparece al instante.
function movesViewDetailHtml(name) {
    const detail = dexDetailCache.moves[name];

    if (!detail) {
        return movesView.failedMove === name
            ? '<p class="mv-detail-status">Could not load this move\'s details.</p>'
            : '<p class="mv-detail-status">Loading...</p>';
    }

    const statChanges = detail.statChanges && detail.statChanges.length > 0
        ? `<div class="dex-chip-row">${detail.statChanges.map((sc) => `
                <span class="dex-chip ${sc.change > 0 ? 'positive' : 'negative'}">${sc.change > 0 ? '+' : ''}${sc.change} ${sc.stat}</span>
            `).join('')}</div>`
        : '';

    return `
        ${dexFactsHtml(detail.facts)}
        <div class="dex-block">
            <h4>What it does</h4>
            <p>${detail.effect || 'No effect description is available for this move yet.'}</p>
            ${statChanges}
        </div>
        ${detail.flavor ? `<div class="dex-block"><h4>In-game description</h4><p class="dex-flavor">${detail.flavor}</p></div>` : ''}
    `;
}

async function toggleMovesViewDetail(name) {
    if (movesView.openMove === name) {
        movesView.openMove = null;
        renderMovesViewRows();
        return;
    }

    movesView.openMove = name;
    movesView.failedMove = null;
    renderMovesViewRows();

    if (dexDetailCache.moves[name]) return;

    const token = movesView.token;
    const entry = movesView.moves.find((move) => move.name === name);
    try {
        dexDetailCache.moves[name] = await fetchMoveDetail(entry);
    } catch (error) {
        movesView.failedMove = name;
    }
    if (movesView.token === token && movesView.openMove === name) {
        renderMovesViewRows();
    }
}

function renderMovesViewRows() {
    const body = modalContent.querySelector('[data-moves-body]');
    if (!body || !movesView.pokemon) return;

    const { term, type, category, learnMethod, sortKey, sortDir } = movesView;
    const minPower = movesView.minPower === '' ? null : Number(movesView.minPower);
    const maxPower = movesView.maxPower === '' ? null : Number(movesView.maxPower);
    const needsData = Boolean(type || category || minPower !== null || maxPower !== null);
    const normalizedTerm = term.trim().toLowerCase().replace(/-/g, ' ');

    let rows = movesView.moves.map((move) => ({
        name: move.name,
        label: capitalizeWords(move.name),
        learn: move.learn || [],
        data: moveDataCache[move.name] || null
    }));

    rows = rows.filter((row) => {
        if (normalizedTerm && !row.name.replace(/-/g, ' ').includes(normalizedTerm)) return false;
        if (learnMethod && !row.learn.some(([method]) => method === learnMethod)) return false;
        if (!needsData) return true;
        if (!row.data) return false; // todavía no se cargó: no se puede filtrar
        if (type && row.data.type !== type) return false;
        if (category && row.data.category !== category) return false;
        if (minPower !== null || maxPower !== null) {
            if (row.data.power === null || row.data.power === undefined) return false;
            if (minPower !== null && row.data.power < minPower) return false;
            if (maxPower !== null && row.data.power > maxPower) return false;
        }
        return true;
    });

    const sortValue = (row) => {
        if (sortKey === 'name') return row.name;
        if (sortKey === 'learn') return learnSortValue(row.learn);
        if (!row.data) return sortKey === 'type' || sortKey === 'category' ? '~' : -1;
        if (sortKey === 'type') return row.data.type;
        if (sortKey === 'category') return row.data.category;
        const value = row.data[sortKey];
        return value === null || value === undefined ? -1 : value;
    };
    rows.sort((a, b) => {
        const va = sortValue(a);
        const vb = sortValue(b);
        if (va < vb) return -1 * sortDir;
        if (va > vb) return 1 * sortDir;
        return a.name.localeCompare(b.name);
    });

    body.innerHTML = rows.length === 0
        ? `<tr><td colspan="6" class="mv-empty">${needsData && movesView.done < movesView.total ? 'Loading move data…' : 'No moves match these filters.'}</td></tr>`
        : rows.map((row) => {
            const isOpen = movesView.openMove === row.name;
            const learnCell = row.learn.length > 0
                ? `<div class="mv-learn-list">${row.learn.slice().sort((a, b) => learnSortValue([a]) - learnSortValue([b])).map(learnChipHtml).join('')}</div>`
                : '<span class="mv-pending">—</span>';
            const detailRow = isOpen
                ? `<tr class="mv-detail-row"><td colspan="6"><div class="mv-detail">${movesViewDetailHtml(row.name)}</div></td></tr>`
                : '';
            if (!row.data) {
                return `<tr class="mv-row ${isOpen ? 'open' : ''}" data-move-name="${row.name}"><td>${row.label}</td><td>${learnCell}</td><td class="mv-pending" colspan="4">…</td></tr>${detailRow}`;
            }
            const d = row.data;
            return `
                <tr class="mv-row ${isOpen ? 'open' : ''}" data-move-name="${row.name}">
                    <td>${row.label}</td>
                    <td>${learnCell}</td>
                    <td><span class="mv-type mv-type-${d.type}">${translateType(d.type)}</span></td>
                    <td><span class="mv-cat mv-cat-${d.category}">${MOVE_CATEGORY_LABELS[d.category] || d.category}</span></td>
                    <td class="num">${movesViewPowerCell(d)}</td>
                    <td class="num">${d.accuracy === null || d.accuracy === undefined ? '—' : `${d.accuracy}%`}</td>
                </tr>
                ${detailRow}
            `;
        }).join('');

    const countEl = modalContent.querySelector('[data-moves-count]');
    if (countEl) countEl.textContent = `${rows.length} of ${movesView.total} moves`;

    const progressEl = modalContent.querySelector('[data-moves-progress]');
    if (progressEl) {
        progressEl.textContent = movesView.done < movesView.total
            ? `Loading move data… ${movesView.done}/${movesView.total}`
            : '';
    }

    modalContent.querySelectorAll('[data-moves-sort]').forEach((th) => {
        const active = th.dataset.movesSort === sortKey;
        th.classList.toggle('sorted', active);
        th.dataset.dir = active ? (sortDir === 1 ? '▲' : '▼') : '';
    });
}

function closeModal() {
    movesView.token += 1;
    pokemonModal.classList.add('hidden');
    pokemonModal.setAttribute('aria-hidden', 'true');
}

function navigateModal(direction) {
    if (!selectedPokemon || filteredPokemons.length === 0) {
        return;
    }

    const currentIndex = filteredPokemons.findIndex((pokemon) => pokemon.apiId === selectedPokemon.apiId);
    if (currentIndex === -1) {
        return;
    }

    const nextIndex = direction === 'next'
        ? (currentIndex + 1) % filteredPokemons.length
        : (currentIndex - 1 + filteredPokemons.length) % filteredPokemons.length;

    openPokemonModal(filteredPokemons[nextIndex]);
}

searchInput.addEventListener('input', (event) => {
    renderPokemons(event.target.value);
});

themeToggle.addEventListener('click', () => {
    const currentTheme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(currentTheme);
});

function handleAbilityActivate(event) {
    const abilityBtn = event.target.closest('[data-ability]');
    if (!abilityBtn) return false;
    applyAbilityFilter(abilityBtn.dataset.ability, abilityBtn.dataset.abilityLabel || abilityBtn.dataset.ability);
    return true;
}

function handleMovesFilterChange(event) {
    const field = event.target.closest('[data-moves-filter]');
    if (!field) return;
    movesView[field.dataset.movesFilter] = field.value;
    renderMovesViewRows();
}
pokemonModal.addEventListener('input', handleMovesFilterChange);
pokemonModal.addEventListener('change', handleMovesFilterChange);

pokemonModal.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
        if (handleAbilityActivate(event)) event.preventDefault();
    }
});

pokemonModal.addEventListener('click', (event) => {
    if (handleAbilityActivate(event)) return;

    if (event.target.closest('[data-open-moves]') && selectedPokemon) {
        openMovesView(selectedPokemon);
        return;
    }
    if (event.target.closest('[data-moves-back]') && movesView.pokemon) {
        openPokemonModal(movesView.pokemon);
        return;
    }
    const sortHeader = event.target.closest('[data-moves-sort]');
    if (sortHeader) {
        const key = sortHeader.dataset.movesSort;
        if (movesView.sortKey === key) {
            movesView.sortDir *= -1;
        } else {
            movesView.sortKey = key;
            // Potencia y precisión arrancan de mayor a menor; el resto A→Z.
            movesView.sortDir = key === 'power' || key === 'accuracy' ? -1 : 1;
        }
        renderMovesViewRows();
        return;
    }
    const moveRow = event.target.closest('[data-move-name]');
    if (moveRow) {
        toggleMovesViewDetail(moveRow.dataset.moveName);
        return;
    }
    if (event.target.closest('[data-moves-reset]')) {
        Object.assign(movesView, { term: '', type: '', category: '', learnMethod: '', minPower: '', maxPower: '' });
        modalContent.querySelectorAll('[data-moves-filter]').forEach((el) => { el.value = ''; });
        renderMovesViewRows();
        return;
    }

    if (event.target.matches('[data-close="true"]')) {
        closeModal();
    }

    if (event.target.matches('[data-nav]')) {
        navigateModal(event.target.dataset.nav);
    }

    const shinyButton = event.target.closest('[data-shiny-toggle]');
    if (shinyButton) {
        const isShiny = shinyButton.getAttribute('aria-pressed') === 'true';
        const image = document.getElementById('modalPokemonImage');
        if (image) {
            image.src = isShiny ? shinyButton.dataset.normalSrc : shinyButton.dataset.shinySrc;
        }
        shinyButton.setAttribute('aria-pressed', String(!isShiny));
        shinyButton.classList.toggle('active', !isShiny);
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        closeModal();
    }
});

// ===== Sistema de solapas =====
document.querySelectorAll('.tab-btn').forEach((button) => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((btn) => {
            btn.classList.toggle('active', btn === button);
            btn.setAttribute('aria-selected', btn === button ? 'true' : 'false');
        });

        const targetTab = button.dataset.tab;
        document.getElementById('pokedexView').classList.toggle('hidden', targetTab !== 'pokedex');
        document.getElementById('speedView').classList.toggle('hidden', targetTab !== 'speed');
        document.getElementById('comparatorView').classList.toggle('hidden', targetTab !== 'comparator');
        // "Damage Calc" y "Random Damage Calc" comparten la misma vista; lo que
        // cambia es el modo (ver setDamageMode).
        const isDamageTab = targetTab === 'damage' || targetTab === 'random-damage';
        document.getElementById('damageView').classList.toggle('hidden', !isDamageTab);
        document.getElementById('dexView').classList.toggle('hidden', targetTab !== 'dex');

        if (targetTab === 'comparator') {
            renderComparator();
        }

        if (targetTab === 'speed') {
            renderSpeedTab(speedSearchInput.value);
        }

        if (isDamageTab) {
            setDamageMode(targetTab === 'random-damage' ? 'random' : 'champions');
            renderDamageCalc();
        }

        if (targetTab === 'dex') {
            initDexTab();
        }
    });
});

// ===== Comparador: datos de naturalezas y sistema de Pokémon Champions =====
// Nivel fijo 50, IVs fijos 31: no son inputs. Los EVs clásicos se reemplazan por
// Puntos de Estadística (PE): 0-32 por stat, 66 en total.
const STAT_KEYS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];
const MAX_SP_PER_STAT = 32;
const MAX_SP_TOTAL = 66;
const COMPARATOR_SLOT_COUNT = 3;
// Color fijo por posición de slot (1º, 2º, 3º), sin importar el Pokémon elegido.
// Se probó pintar según el tipo primario, pero dos Pokémon del mismo tipo (ej. dos
// fuego) terminaban con el mismo color y, aunque el trazo tuviera un patrón distinto,
// costaba mucho distinguirlos a simple vista cuando sus polígonos se superponían.
// Con un color fijo por slot, los 3 son siempre claramente distintos.
const COMPARATOR_COLORS = ['#ff7a59', '#70b7ff', '#8ce99a'];

// Además del color, cada slot dibuja su línea con un estilo propio y fijo: el 1º
// siempre sólida, el 2º siempre punteada (puntos chicos), el 3º siempre a base de
// círculos más grandes siguiendo la línea. Es una segunda señal redundante (útil si
// dos colores se ven parecidos, en escala de grises, o para quien tenga dificultad
// para distinguir colores), no un reemplazo del color.
const CHART_STROKE_PATTERNS = [
    { dasharray: null, width: 2, cap: 'butt' },      // Slot 1: línea continua
    { dasharray: '1 6', width: 2.5, cap: 'round' },  // Slot 2: línea punteada
    { dasharray: '0.1 12', width: 5, cap: 'round' }  // Slot 3: círculos siguiendo la línea
];

// Color "oficial" de cada tipo (el mismo criterio que usan las tarjetas de tipo en
// la mayoría de los juegos/fan sites). Ya NO se usa para pintar los slots del
// comparador (ver COMPARATOR_COLORS arriba). El tipo de cada Pokémon se sigue
// viendo como texto en su columna; esto queda disponible por si en el futuro se
// quiere usar para, por ejemplo, insignias de tipo con color en otra parte de la página.
const TYPE_COLORS = {
    normal: '#A8A878',
    fire: '#F08030',
    water: '#6890F0',
    electric: '#F8D030',
    grass: '#78C850',
    ice: '#98D8D8',
    fighting: '#C03028',
    poison: '#A040A0',
    ground: '#E0C068',
    flying: '#A890F0',
    psychic: '#F85888',
    bug: '#A8B820',
    rock: '#B8A038',
    ghost: '#705898',
    dragon: '#7038F8',
    dark: '#705848',
    steel: '#B8B8D0',
    fairy: '#EE99AC'
};

function getPokemonColor(pokemon) {
    const primaryType = pokemon.typeSlugs && pokemon.typeSlugs[0];
    return TYPE_COLORS[primaryType] || '#8f8f8f';
}

const NATURES = {
    hardy: { boost: null, hinder: null },
    lonely: { boost: 'attack', hinder: 'defense' },
    brave: { boost: 'attack', hinder: 'speed' },
    adamant: { boost: 'attack', hinder: 'special-attack' },
    naughty: { boost: 'attack', hinder: 'special-defense' },
    bold: { boost: 'defense', hinder: 'attack' },
    docile: { boost: null, hinder: null },
    relaxed: { boost: 'defense', hinder: 'speed' },
    impish: { boost: 'defense', hinder: 'special-attack' },
    lax: { boost: 'defense', hinder: 'special-defense' },
    timid: { boost: 'speed', hinder: 'attack' },
    hasty: { boost: 'speed', hinder: 'defense' },
    serious: { boost: null, hinder: null },
    jolly: { boost: 'speed', hinder: 'special-attack' },
    naive: { boost: 'speed', hinder: 'special-defense' },
    modest: { boost: 'special-attack', hinder: 'attack' },
    mild: { boost: 'special-attack', hinder: 'defense' },
    quiet: { boost: 'special-attack', hinder: 'speed' },
    bashful: { boost: null, hinder: null },
    rash: { boost: 'special-attack', hinder: 'special-defense' },
    calm: { boost: 'special-defense', hinder: 'attack' },
    gentle: { boost: 'special-defense', hinder: 'defense' },
    sassy: { boost: 'special-defense', hinder: 'speed' },
    careful: { boost: 'special-defense', hinder: 'special-attack' },
    quirky: { boost: null, hinder: null }
};

const NATURE_LABELS_EN = {
    hardy: 'Hardy', lonely: 'Lonely', brave: 'Brave', adamant: 'Adamant', naughty: 'Naughty',
    bold: 'Bold', docile: 'Docile', relaxed: 'Relaxed', impish: 'Impish', lax: 'Lax',
    timid: 'Timid', hasty: 'Hasty', serious: 'Serious', jolly: 'Jolly', naive: 'Naive',
    modest: 'Modest', mild: 'Mild', quiet: 'Quiet', bashful: 'Bashful', rash: 'Rash',
    calm: 'Calm', gentle: 'Gentle', sassy: 'Sassy', careful: 'Careful', quirky: 'Quirky'
};

function emptySlot() {
    return {
        pokemon: null,
        natureKey: 'hardy',
        sp: { hp: 0, attack: 0, defense: 0, 'special-attack': 0, 'special-defense': 0, speed: 0 },
        choiceScarf: false,
        searchTerm: '',
        abilitiesInfo: null
    };
}

const comparatorSlots = Array.from({ length: COMPARATOR_SLOT_COUNT }, emptySlot);

// Reutiliza fetchAbilityInfo (la misma que usa el modal de detalle) pero con caché,
// para no volver a pedir/traducir una habilidad que ya vimos antes.
const abilityInfoCache = {};

async function getCachedAbilityInfo(abilityRef) {
    if (abilityInfoCache[abilityRef.url]) {
        return abilityInfoCache[abilityRef.url];
    }
    const info = await fetchAbilityInfo(abilityRef);
    abilityInfoCache[abilityRef.url] = info;
    return info;
}

// Trae (con caché) el nombre + descripción de cada habilidad del Pokémon elegido
// en un slot del comparador, y vuelve a pintar el comparador cuando están listas
// para que el tooltip al pasar el mouse muestre el efecto real.
async function loadComparatorAbilities(index, pokemon) {
    try {
        const infoList = await Promise.all(pokemon.abilities.map(getCachedAbilityInfo));
        const slot = comparatorSlots[index];
        // Si mientras se cargaba el usuario cambió el Pokémon de ese slot, no pisamos nada.
        if (!slot.pokemon || slot.pokemon.apiId !== pokemon.apiId) {
            return;
        }
        const infoByName = {};
        pokemon.abilities.forEach((ability, i) => {
            infoByName[ability.name] = infoList[i];
        });
        slot.abilitiesInfo = infoByName;
        renderComparator();
    } catch (error) {
        // Si falla la traducción, se sigue mostrando el nombre sin tooltip.
    }
}

function getBaseStat(pokemon, statKey) {
    const stat = pokemon.stats.find((s) => s.name === statKey);
    return stat ? stat.value : 0;
}

function getSpTotal(slot) {
    return STAT_KEYS.reduce((sum, key) => sum + slot.sp[key], 0);
}

// Fórmula de Pokémon Champions (nivel 50, IVs 31 fijos):
// PS = Base + 75 + PE · Resto = floor((Base + 20 + PE) x Naturaleza)
function computeChampionsStat(pokemon, slot, statKey) {
    const base = getBaseStat(pokemon, statKey);
    const sp = slot.sp[statKey];

    if (statKey === 'hp') {
        return base + 75 + sp;
    }

    const nature = NATURES[slot.natureKey] || { boost: null, hinder: null };
    let natureMultiplier = 1;
    if (nature.boost === statKey) natureMultiplier = 1.1;
    if (nature.hinder === statKey) natureMultiplier = 0.9;

    let value = Math.floor((base + 20 + sp) * natureMultiplier);

    if (statKey === 'speed' && slot.choiceScarf) {
        value = Math.floor(value * 1.5);
    }

    return value;
}

function renderSearchResults(index, term) {
    const resultsContainer = document.querySelector(`.comparator-search-results[data-slot="${index}"]`);
    if (!resultsContainer) return;

    const normalized = term.trim().toLowerCase();
    if (normalized === '') {
        resultsContainer.innerHTML = '';
        return;
    }

    const matches = allPokemons
        .filter((p) => `${p.id} ${p.name}`.toLowerCase().includes(normalized))
        .slice(0, 8);

    resultsContainer.innerHTML = matches.length === 0
        ? '<p class="comparator-no-results">No results</p>'
        : matches.map((p) => `
            <button type="button" class="comparator-result-item" data-slot="${index}" data-api-id="${p.apiId}">
                <img src="${p.image}" alt="${p.name}" />
                <span>${p.id} ${p.name}</span>
            </button>
        `).join('');
}

function updateSlotComputedValues(index) {
    const slot = comparatorSlots[index];
    if (!slot.pokemon) return;

    STAT_KEYS.forEach((key) => {
        const el = document.querySelector(`[data-computed="${index}-${key}"]`);
        if (el) {
            el.textContent = computeChampionsStat(slot.pokemon, slot, key);
        }
    });

    const totalEl = document.querySelector(`[data-sp-total="${index}"]`);
    if (totalEl) {
        totalEl.textContent = getSpTotal(slot);
    }
}

function renderComparator() {
    const container = document.getElementById('comparatorSlots');

    if (allPokemons.length === 0) {
        container.innerHTML = '<p class="empty-state">Loading Pokémon...</p>';
        return;
    }

    container.innerHTML = '';
    const fragment = document.createDocumentFragment();

    comparatorSlots.forEach((slot, index) => {
        const column = document.createElement('div');
        column.className = 'comparator-column';
        const slotColor = COMPARATOR_COLORS[index];
        column.style.setProperty('--slot-color', slotColor);

        if (!slot.pokemon) {
            column.innerHTML = `
                <div class="comparator-search">
                    <input type="text" class="comparator-search-input" data-slot="${index}" placeholder="Search Pokémon..." value="${slot.searchTerm}" />
                    <div class="comparator-search-results" data-slot="${index}"></div>
                </div>
            `;
        } else {
            const pokemon = slot.pokemon;
            column.innerHTML = `
                <button class="comparator-remove" type="button" data-remove-slot="${index}" aria-label="Remove">×</button>
                <button type="button" class="comparator-open-details" data-open-details="${pokemon.apiId}">
                    <img class="comparator-image" src="${pokemon.image}" alt="${pokemon.name}" />
                    <p class="comparator-id">${pokemon.id}</p>
                    <h3 class="comparator-name">${pokemon.name}</h3>
                </button>
                <div class="types">${pokemon.types}</div>

                <div class="comparator-abilities">
                    ${pokemon.abilities.map((a) => {
                        const info = slot.abilitiesInfo && slot.abilitiesInfo[a.name];
                        const label = info ? info.name : capitalizeWords(a.name);
                        const description = info ? info.description : 'Loading description…';
                        return `
                            <span class="ability-btn" tabindex="0">
                                ${label}${a.isHidden ? ' (Hidden)' : ''}
                                <span class="ability-tooltip">${description}</span>
                            </span>
                        `;
                    }).join('')}
                </div>

                <label class="comparator-field">
                    Nature
                    <select data-slot="${index}" class="comparator-nature">
                        ${Object.keys(NATURES).map((key) => `
                            <option value="${key}" ${slot.natureKey === key ? 'selected' : ''}>
                                ${NATURE_LABELS_EN[key]}${NATURES[key].boost ? ` (+${translateStatName(NATURES[key].boost)} / -${translateStatName(NATURES[key].hinder)})` : ' (Neutral)'}
                            </option>
                        `).join('')}
                    </select>
                </label>

                ${pokemon.isMega ? `
                    <p class="comparator-mega-note">Already holding the Mega Stone — can't use a Choice Scarf.</p>
                ` : `
                    <label class="comparator-field comparator-checkbox">
                        <input type="checkbox" data-slot="${index}" class="comparator-scarf" ${slot.choiceScarf ? 'checked' : ''} />
                        Choice Scarf (+50% Speed)
                    </label>
                `}

                <div class="comparator-sp-budget">
                    Points used: <strong data-sp-total="${index}">${getSpTotal(slot)}</strong> / ${MAX_SP_TOTAL}
                </div>

                <div class="comparator-stats">
                    ${STAT_KEYS.map((key) => `
                        <div class="comparator-stat-row">
                            <span>${translateStatName(key)}</span>
                            <input type="number" min="0" max="${MAX_SP_PER_STAT}" data-slot="${index}" data-stat="${key}" class="comparator-sp-input" value="${slot.sp[key]}" />
                            <strong data-computed="${index}-${key}">${computeChampionsStat(pokemon, slot, key)}</strong>
                        </div>
                    `).join('')}
                </div>
            `;
        }

        fragment.appendChild(column);
    });

    container.appendChild(fragment);
    renderComparatorChart();
    renderComparatorInsights();
}

function renderComparatorChart() {
    const container = document.getElementById('comparatorChart');
    const activeSlots = comparatorSlots
        .map((slot, index) => ({ slot, index }))
        .filter(({ slot }) => slot.pokemon);

    if (activeSlots.length === 0) {
        container.innerHTML = '';
        return;
    }

    const size = 320;
    const center = size / 2;
    const radius = size / 2 - 40;
    const angleStep = (Math.PI * 2) / STAT_KEYS.length;

    const allValues = activeSlots.flatMap(({ slot }) =>
        STAT_KEYS.map((key) => computeChampionsStat(slot.pokemon, slot, key))
    );
    const maxValue = Math.max(200, ...allValues) + 20;

    function pointFor(statIndex, value) {
        const angle = angleStep * statIndex - Math.PI / 2;
        const distance = (value / maxValue) * radius;
        return {
            x: center + distance * Math.cos(angle),
            y: center + distance * Math.sin(angle)
        };
    }

    let axesSvg = '';
    let labelsSvg = '';
    STAT_KEYS.forEach((key, i) => {
        const outer = pointFor(i, maxValue);
        axesSvg += `<line x1="${center}" y1="${center}" x2="${outer.x}" y2="${outer.y}" stroke="rgba(255,255,255,0.15)" stroke-width="1" />`;

        const labelPoint = pointFor(i, maxValue + 18);
        labelsSvg += `<text x="${labelPoint.x}" y="${labelPoint.y}" fill="rgba(255,255,255,0.75)" font-size="11" text-anchor="middle" dominant-baseline="middle">${translateStatName(key)}</text>`;
    });

    let ringsSvg = '';
    [0.25, 0.5, 0.75, 1].forEach((fraction) => {
        const points = STAT_KEYS.map((key, i) => {
            const p = pointFor(i, maxValue * fraction);
            return `${p.x},${p.y}`;
        }).join(' ');
        ringsSvg += `<polygon points="${points}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1" />`;
    });

    // Ícono de leyenda que representa el patrón de línea de cada slot: una línea
    // para el 1º (sólida), dos líneas para el 2º (punteada) y un círculo para el
    // 3º (círculos siguiendo la línea).
    function legendIconSvg(index, color) {
        if (index === 1) {
            return `
                <svg class="chart-legend-icon" width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                    <line x1="1" y1="6" x2="9" y2="6" stroke="${color}" stroke-width="3" stroke-linecap="round" />
                    <line x1="15" y1="6" x2="23" y2="6" stroke="${color}" stroke-width="3" stroke-linecap="round" />
                </svg>
            `;
        }
        if (index === 2) {
            return `
                <svg class="chart-legend-icon" width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                    <circle cx="12" cy="6" r="4" fill="${color}" />
                </svg>
            `;
        }
        return `
            <svg class="chart-legend-icon" width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                <line x1="1" y1="6" x2="23" y2="6" stroke="${color}" stroke-width="3" stroke-linecap="round" />
            </svg>
        `;
    }

    let polygonsSvg = '';
    activeSlots.forEach(({ slot, index }) => {
        const points = STAT_KEYS.map((key, i) => {
            const value = computeChampionsStat(slot.pokemon, slot, key);
            const p = pointFor(i, value);
            return `${p.x},${p.y}`;
        }).join(' ');
        const color = COMPARATOR_COLORS[index];
        const pattern = CHART_STROKE_PATTERNS[index] || CHART_STROKE_PATTERNS[0];
        const dashAttr = pattern.dasharray ? `stroke-dasharray="${pattern.dasharray}"` : '';
        polygonsSvg += `<polygon points="${points}" fill="${color}33" stroke="${color}" stroke-width="${pattern.width}" stroke-linecap="${pattern.cap}" stroke-linejoin="round" ${dashAttr} />`;
    });

    const legendHtml = activeSlots.map(({ slot, index }) => `
        <div class="chart-legend-item">
            ${legendIconSvg(index, COMPARATOR_COLORS[index])}
            ${slot.pokemon.name}
        </div>
    `).join('');

    container.innerHTML = `
        <svg viewBox="0 0 ${size} ${size + 30}" class="radar-svg">
            ${ringsSvg}
            ${axesSvg}
            ${polygonsSvg}
            ${labelsSvg}
        </svg>
        <div class="chart-legend">${legendHtml}</div>
    `;
}

function renderComparatorInsights() {
    const container = document.getElementById('comparatorInsights');
    const activeSlots = comparatorSlots
        .map((slot, index) => ({ slot, index }))
        .filter(({ slot }) => slot.pokemon);

    if (activeSlots.length < 2) {
        container.innerHTML = '';
        return;
    }

    const speedInfo = activeSlots.map(({ slot }) => ({
        name: slot.pokemon.name,
        speed: computeChampionsStat(slot.pokemon, slot, 'speed')
    }));

    const lines = [];
    for (let i = 0; i < speedInfo.length; i += 1) {
        for (let j = i + 1; j < speedInfo.length; j += 1) {
            const a = speedInfo[i];
            const b = speedInfo[j];
            if (a.speed === b.speed) {
                lines.push(`${a.name} and ${b.name} have the same Speed (${a.speed}).`);
            } else {
                const faster = a.speed > b.speed ? a : b;
                const slower = a.speed > b.speed ? b : a;
                const diff = faster.speed - slower.speed;
                lines.push(`${faster.name} is faster than ${slower.name} by ${diff} point${diff === 1 ? '' : 's'} (${faster.speed} vs ${slower.speed}).`);
            }
        }
    }

    container.innerHTML = `
        <h3>Speed</h3>
        <ul>${lines.map((line) => `<li>${line}</li>`).join('')}</ul>
    `;
}

document.getElementById('comparatorSlots').addEventListener('input', (event) => {
    const searchInput = event.target.closest('.comparator-search-input');
    if (searchInput) {
        const index = Number(searchInput.dataset.slot);
        comparatorSlots[index].searchTerm = searchInput.value;
        renderSearchResults(index, searchInput.value);
        return;
    }

    const spInput = event.target.closest('.comparator-sp-input');
    if (spInput) {
        const index = Number(spInput.dataset.slot);
        const statKey = spInput.dataset.stat;
        const slot = comparatorSlots[index];

        let value = Math.max(0, Math.min(MAX_SP_PER_STAT, Number(spInput.value) || 0));
        const otherTotal = getSpTotal(slot) - slot.sp[statKey];
        if (otherTotal + value > MAX_SP_TOTAL) {
            value = MAX_SP_TOTAL - otherTotal;
        }
        slot.sp[statKey] = value;
        spInput.value = value;

        updateSlotComputedValues(index);
        renderComparatorChart();
        renderComparatorInsights();
    }
});

document.getElementById('comparatorSlots').addEventListener('change', (event) => {
    const natureSelect = event.target.closest('.comparator-nature');
    if (natureSelect) {
        const index = Number(natureSelect.dataset.slot);
        comparatorSlots[index].natureKey = natureSelect.value;
        renderComparator();
        return;
    }

    const scarfCheckbox = event.target.closest('.comparator-scarf');
    if (scarfCheckbox) {
        const index = Number(scarfCheckbox.dataset.slot);
        comparatorSlots[index].choiceScarf = scarfCheckbox.checked;
        renderComparator();
    }
});

document.getElementById('comparatorSlots').addEventListener('click', (event) => {
    const openDetailsBtn = event.target.closest('[data-open-details]');
    if (openDetailsBtn) {
        const apiId = Number(openDetailsBtn.dataset.openDetails);
        const pokemon = allPokemons.find((p) => p.apiId === apiId);
        if (pokemon) {
            openPokemonModal(pokemon);
        }
        return;
    }

    const resultItem = event.target.closest('.comparator-result-item');
    if (resultItem) {
        const index = Number(resultItem.dataset.slot);
        const apiId = Number(resultItem.dataset.apiId);
        const pokemon = allPokemons.find((p) => p.apiId === apiId);
        if (pokemon) {
            comparatorSlots[index].pokemon = pokemon;
            comparatorSlots[index].searchTerm = '';
            // Las megaevoluciones ya llevan la megapiedra equipada: no pueden
            // llevar además un Pañuelo Elegido.
            if (pokemon.isMega) {
                comparatorSlots[index].choiceScarf = false;
            }
            loadComparatorAbilities(index, pokemon);
        }
        renderComparator();
        return;
    }

    const removeBtn = event.target.closest('[data-remove-slot]');
    if (removeBtn) {
        const index = Number(removeBtn.dataset.removeSlot);
        comparatorSlots[index] = emptySlot();
        renderComparator();
    }
});

// ===== Damage Calculator — Phase 2: Field conditions =====
const FIELD_FORMAT_OPTIONS = [
    { value: 'singles', label: 'Singles' },
    { value: 'doubles', label: 'Doubles' }
];
const FIELD_TERRAIN_OPTIONS = [
    { value: 'none', label: 'None' },
    { value: 'electric', label: 'Electric' },
    { value: 'grassy', label: 'Grassy' },
    { value: 'misty', label: 'Misty' },
    { value: 'psychic', label: 'Psychic' }
];
const FIELD_WEATHER_OPTIONS = [
    { value: 'none', label: 'None' },
    { value: 'sun', label: 'Sun' },
    { value: 'rain', label: 'Rain' },
    { value: 'sand', label: 'Sand' },
    { value: 'snow', label: 'Snow' }
];
const FIELD_GLOBAL_TOGGLES = [
    { key: 'fairyAura', label: 'Fairy Aura' },
    { key: 'gravity', label: 'Gravity' },
    { key: 'trickRoom', label: 'Trick Room' }
];

// Order mirrors the reference calculator's side-condition list. "pair" renders
// two buttons sharing one row (Reflect/Light Screen), "spikes" renders a
// labeled 0-3 segmented stepper instead of a plain on/off button.
const FIELD_SIDE_ROWS = [
    { type: 'toggle', key: 'protect', label: 'Protect' },
    { type: 'toggle', key: 'helpingHand', label: 'Helping Hand' },
    { type: 'toggle', key: 'auroraVeil', label: 'Aurora Veil' },
    { type: 'pair', items: [
        { key: 'reflect', label: 'Reflect' },
        { key: 'lightScreen', label: 'Light Screen' }
    ] },
    { type: 'toggle', key: 'tailwind', label: 'Tailwind' },
    { type: 'toggle', key: 'friendGuard', label: 'Friend Guard' },
    { type: 'toggle', key: 'stealthRock', label: 'Stealth Rock' },
    { type: 'spikes' },
    { type: 'toggle', key: 'steelySpirit', label: 'Steely Spirit' },
    { type: 'toggle', key: 'ingrain', label: 'Ingrain' },
    { type: 'toggle', key: 'charge', label: 'Charge' },
    { type: 'toggle', key: 'aquaRing', label: 'Aqua Ring' }
];

function emptyFieldSide() {
    return {
        protect: false,
        helpingHand: false,
        auroraVeil: false,
        reflect: false,
        lightScreen: false,
        tailwind: false,
        leechSeed: false,
        friendGuard: false,
        stealthRock: false,
        spikes: 0,
        steelySpirit: false,
        saltCure: false,
        ingrain: false,
        curse: false,
        binding: false,
        charge: false,
        aquaRing: false
    };
}

// Global to the whole battle (format/terrain/weather/Fairy Aura/Gravity) plus
// one independent side per Pokémon slot, since side conditions like Stealth
// Rock or Spikes only affect the Pokémon standing on that side of the field.
let damageField = {
    format: 'doubles',
    terrain: 'none',
    weather: 'none',
    fairyAura: false,
    gravity: false,
    trickRoom: false,
    sides: [emptyFieldSide(), emptyFieldSide()]
};

// ===== Entry abilities that set weather / terrain =====
// When a Pokémon with one of these switches in, it sets the field automatically.
// Mapped by the PokeAPI ability slug.
const WEATHER_SETTING_ABILITIES = {
    drought: 'sun',
    'orichalcum-pulse': 'sun',
    drizzle: 'rain',
    'primordial-sea': 'rain',
    'desolate-land': 'sun',
    'sand-stream': 'sand',
    'sand-spit': 'sand',
    'snow-warning': 'snow'
};

const TERRAIN_SETTING_ABILITIES = {
    'grassy-surge': 'grassy',
    'electric-surge': 'electric',
    'hadron-engine': 'electric',
    'misty-surge': 'misty',
    'psychic-surge': 'psychic'
};

// Abilities that suppress weather entirely while the Pokémon is on the field.
const WEATHER_SUPPRESSING_ABILITIES = ['air-lock', 'cloud-nine'];

function getAbilityFieldEffect(abilitySlug) {
    if (!abilitySlug) return null;
    if (WEATHER_SETTING_ABILITIES[abilitySlug]) {
        return { kind: 'weather', value: WEATHER_SETTING_ABILITIES[abilitySlug] };
    }
    if (TERRAIN_SETTING_ABILITIES[abilitySlug]) {
        return { kind: 'terrain', value: TERRAIN_SETTING_ABILITIES[abilitySlug] };
    }
    if (WEATHER_SUPPRESSING_ABILITIES.includes(abilitySlug)) {
        return { kind: 'weather', value: 'none' };
    }
    return null;
}

// Applies the entry-ability field effect for a slot. Later slots win ties, which
// mirrors the real game: the most recent Pokémon to switch in overwrites the field.
// Tracks which field values were set by an ability rather than by hand. Only
// those get cleared on re-sync, so a weather/terrain the user picked manually
// isn't wiped out every time an unrelated ability changes.
let abilityDrivenField = { weather: false, terrain: false };

function applyAbilityFieldEffects() {
    let changed = false;

    // Clear whatever a previous ability had set, so removing/changing the
    // Pokémon (or its ability) returns the field to normal.
    ['weather', 'terrain'].forEach((kind) => {
        if (abilityDrivenField[kind]) {
            if (damageField[kind] !== 'none') {
                damageField[kind] = 'none';
                changed = true;
            }
            abilityDrivenField[kind] = false;
        }
    });

    damageSlots.forEach((slot) => {
        if (!slot.pokemon || !slot.abilityName) return;
        const effect = getAbilityFieldEffect(slot.abilityName);
        if (!effect) return;

        if (damageField[effect.kind] !== effect.value) {
            damageField[effect.kind] = effect.value;
            changed = true;
        }
        abilityDrivenField[effect.kind] = true;
    });

    return changed;
}

// Called whenever a Pokémon or its ability changes: re-applies field effects and
// repaints the Field panel so the user sees the weather/terrain button light up.
function syncAbilityFieldEffects() {
    const changed = applyAbilityFieldEffects();
    if (changed) {
        renderDamageFieldPanel();
    }
    return changed;
}

function fieldSegmentedHtml(scope, key, options, currentValue, sideIndex) {
    return `
        <div class="dmg-field-segmented">
            ${options.map((opt) => `
                <button type="button"
                    class="${String(currentValue) === String(opt.value) ? 'active' : ''}"
                    data-field-scope="${scope}"
                    data-field-key="${key}"
                    data-field-value="${opt.value}"
                    ${sideIndex !== undefined ? `data-field-side-index="${sideIndex}"` : ''}>
                    ${opt.label}
                </button>
            `).join('')}
        </div>
    `;
}

function fieldToggleButtonHtml(scope, key, label, isActive, sideIndex) {
    return `
        <button type="button"
            class="dmg-field-toggle-btn ${isActive ? 'active' : ''}"
            data-field-scope="${scope}"
            data-field-key="${key}"
            ${sideIndex !== undefined ? `data-field-side-index="${sideIndex}"` : ''}>
            ${label}
        </button>
    `;
}

function fieldSideHeaderHtml(index) {
    const slot = damageSlots[index];
    if (slot && slot.pokemon) {
        return `
            <div class="dmg-field-side-header">
                <img src="${slot.pokemon.image}" alt="${slot.pokemon.name}" />
                <span>${slot.pokemon.name}'s side</span>
            </div>
        `;
    }
    return `<div class="dmg-field-side-header"><span>Pokémon ${index + 1}'s side</span></div>`;
}

function renderFieldSideRows(sideIndex) {
    const side = damageField.sides[sideIndex];
    return FIELD_SIDE_ROWS.map((row) => {
        if (row.type === 'toggle') {
            return fieldToggleButtonHtml('side', row.key, row.label, side[row.key], sideIndex);
        }
        if (row.type === 'pair') {
            return `
                <div class="dmg-field-pair-row">
                    ${row.items.map((item) => fieldToggleButtonHtml('side', item.key, item.label, side[item.key], sideIndex)).join('')}
                </div>
            `;
        }
        // spikes: labeled 0-3 stepper instead of a plain toggle
        return `
            <div class="dmg-field-spikes-row">
                <span class="dmg-field-spikes-label">Spikes</span>
                ${fieldSegmentedHtml('side', 'spikes', [
                    { value: 0, label: '0' },
                    { value: 1, label: '1' },
                    { value: 2, label: '2' },
                    { value: 3, label: '3' }
                ], side.spikes, sideIndex)}
            </div>
        `;
    }).join('');
}

function getActiveAbilityFieldNotes() {
    const notes = [];

    damageSlots.forEach((slot) => {
        if (!slot.pokemon || !slot.abilityName) return;
        const effect = getAbilityFieldEffect(slot.abilityName);
        if (!effect) return;

        const info = slot.abilitiesInfo && slot.abilitiesInfo[slot.abilityName];
        const abilityLabel = info ? info.name : capitalizeWords(slot.abilityName);

        if (effect.kind === 'weather' && effect.value === 'none') {
            notes.push(`${slot.pokemon.name}'s ${abilityLabel} suppresses weather.`);
        } else {
            const optionList = effect.kind === 'weather' ? FIELD_WEATHER_OPTIONS : FIELD_TERRAIN_OPTIONS;
            const option = optionList.find((o) => o.value === effect.value);
            const valueLabel = option ? option.label : effect.value;
            notes.push(`${slot.pokemon.name}'s ${abilityLabel} sets ${valueLabel} ${effect.kind}.`);
        }
    });

    return notes;
}

function renderDamageFieldPanel() {
    const container = document.getElementById('damageFieldPanel');
    if (!container) return;

    const abilityNotes = getActiveAbilityFieldNotes();
    const notesHtml = abilityNotes.length === 0 ? '' : `
        <div class="dmg-field-ability-notes">
            ${abilityNotes.map((note) => `<p>${note}</p>`).join('')}
        </div>
    `;

    container.innerHTML = `
        ${notesHtml}
        <div class="dmg-field-global">
            <div class="dmg-field-group">
                <span class="dmg-field-group-label">Battle Format</span>
                ${fieldSegmentedHtml('global', 'format', FIELD_FORMAT_OPTIONS, damageField.format)}
            </div>
            <div class="dmg-field-group">
                <span class="dmg-field-group-label">Terrain</span>
                ${fieldSegmentedHtml('global', 'terrain', FIELD_TERRAIN_OPTIONS, damageField.terrain)}
            </div>
            <div class="dmg-field-group">
                <span class="dmg-field-group-label">Weather</span>
                ${fieldSegmentedHtml('global', 'weather', FIELD_WEATHER_OPTIONS, damageField.weather)}
            </div>
            <div class="dmg-field-pair-row dmg-field-global-toggles">
                ${FIELD_GLOBAL_TOGGLES.map((t) => fieldToggleButtonHtml('global', t.key, t.label, damageField[t.key])).join('')}
            </div>
        </div>

        <div class="dmg-field-sides">
            <div class="dmg-field-side">
                ${fieldSideHeaderHtml(0)}
                <div class="dmg-field-side-buttons">${renderFieldSideRows(0)}</div>
            </div>
            <div class="dmg-field-side">
                ${fieldSideHeaderHtml(1)}
                <div class="dmg-field-side-buttons">${renderFieldSideRows(1)}</div>
            </div>
        </div>
    `;
}

document.getElementById('damageFieldPanel').addEventListener('click', (event) => {
    const segmentBtn = event.target.closest('.dmg-field-segmented button');
    if (segmentBtn) {
        const scope = segmentBtn.dataset.fieldScope;
        const key = segmentBtn.dataset.fieldKey;
        const rawValue = segmentBtn.dataset.fieldValue;

        if (scope === 'global') {
            damageField[key] = rawValue;
            // Picking weather/terrain by hand overrides the ability, and stops
            // it from being cleared the next time abilities re-sync.
            if (key === 'weather' || key === 'terrain') {
                abilityDrivenField[key] = false;
            }
        } else {
            const sideIndex = Number(segmentBtn.dataset.fieldSideIndex);
            damageField.sides[sideIndex][key] = key === 'spikes' ? Number(rawValue) : rawValue;
        }
        renderDamageFieldPanel();
        return;
    }

    const toggleBtn = event.target.closest('.dmg-field-toggle-btn');
    if (toggleBtn) {
        const scope = toggleBtn.dataset.fieldScope;
        const key = toggleBtn.dataset.fieldKey;

        if (scope === 'global') {
            damageField[key] = !damageField[key];
        } else {
            const sideIndex = Number(toggleBtn.dataset.fieldSideIndex);
            damageField.sides[sideIndex][key] = !damageField.sides[sideIndex][key];
        }
        renderDamageFieldPanel();
    }
});

document.querySelectorAll('.damage-subtab-btn').forEach((button) => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.damage-subtab-btn').forEach((btn) => {
            btn.classList.toggle('active', btn === button);
            btn.setAttribute('aria-selected', btn === button ? 'true' : 'false');
        });

        const target = button.dataset.damageSubtab;
        document.getElementById('damageSlots').classList.toggle('hidden', target !== 'setup');
        document.getElementById('damageImportPanel').classList.toggle('hidden', target !== 'setup');
        document.getElementById('damageFieldPanel').classList.toggle('hidden', target !== 'field');

        if (target === 'field') {
            renderDamageFieldPanel();
        }
    });
});

// ===== Evolution stage data =====
// Both the Damage Calc search and the Popular Sets search should only offer
// fully-evolved Pokémon (competitive teams almost never run mid-evolutions).
// Fetched lazily (only when one of those tabs is first opened) since it means
// pulling every evolution chain in the game — no reason to pay that cost for
// people who just want the plain Pokédex or Comparator.
const FINAL_EVOLUTION_SPECIES = new Set();
let evolutionDataLoaded = false;
let evolutionDataLoadingPromise = null;

// especie -> especie de la que evoluciona (Incineroar -> Torracat -> Litten).
// Sirve para heredar los movimientos huevo de la primera etapa.
const EVOLVES_FROM = {};

function walkEvolutionChain(node, parentSpecies = null) {
    if (!node || !node.species) return;
    if (parentSpecies) EVOLVES_FROM[node.species.name] = parentSpecies;
    if (!node.evolves_to || node.evolves_to.length === 0) {
        // Leaf of the chain = nothing left to evolve into = fully evolved.
        FINAL_EVOLUTION_SPECIES.add(node.species.name);
    } else {
        node.evolves_to.forEach((child) => walkEvolutionChain(child, node.species.name));
    }
}

async function ensureEvolutionDataLoaded() {
    if (evolutionDataLoaded) return;
    if (evolutionDataLoadingPromise) return evolutionDataLoadingPromise;

    evolutionDataLoadingPromise = (async () => {
        try {
            const listResponse = await fetch('https://pokeapi.co/api/v2/evolution-chain?limit=600');
            const listData = await listResponse.json();

            const chainResults = await Promise.allSettled(
                listData.results.map((entry) => fetch(entry.url).then((res) => res.json()))
            );

            chainResults.forEach((result) => {
                if (result.status === 'fulfilled' && result.value.chain) {
                    walkEvolutionChain(result.value.chain);
                }
            });

            evolutionDataLoaded = true;
        } catch (error) {
            // If this fails, isFinalEvolution() keeps failing open (shows everyone)
            // rather than leaving the search permanently empty.
        }
    })();

    return evolutionDataLoadingPromise;
}

// Fails open (shows the Pokémon) before the data has loaded, so search results
// aren't empty during the brief window while the evolution chains are fetching.
function isFinalEvolution(pokemon) {
    // Formas que agregamos a mano (Floette Flor Eterna y su Mega): no están en
    // ninguna cadena evolutiva de la PokeAPI, así que sin esto el filtro las
    // descartaba y desaparecían del buscador de la calculadora y de Popular Sets.
    if (pokemon.alwaysFinal) return true;
    if (!evolutionDataLoaded) return true;
    return FINAL_EVOLUTION_SPECIES.has(pokemon.speciesSlug);
}

// ===== Damage Calculator — Phase 1: Pokémon setup panels =====
// Reuses the Champions stat system (SP + Nature) from the Comparator, and adds
// in-battle stat stages (-6 to +6) on top, since damage calcs need the "battle
// stat" (after boosts/drops), not just the resting real stat.
const DAMAGE_SLOT_COUNT = 2;
const DAMAGE_MOVE_COUNT = 4;

// Classic stat stage multiplier table (applies to Atk/Def/SpA/SpD/Spe, never HP).
// Index 0 = stage -6, index 6 = stage 0, index 12 = stage +6.
const STAGE_MULTIPLIERS = [
    2 / 8, 2 / 7, 2 / 6, 2 / 5, 2 / 4, 2 / 3,
    1,
    3 / 2, 2, 5 / 2, 3, 7 / 2, 4
];

function stageMultiplier(stage) {
    const clamped = Math.max(-6, Math.min(6, stage || 0));
    return STAGE_MULTIPLIERS[clamped + 6];
}

// Not exhaustive yet — this is just the item picker for Phase 1. Item effects on
// the actual damage math are wired in during Phase 3.
const ITEM_LIST = [
    'Leftovers', 'Life Orb', 'Choice Band', 'Choice Specs', 'Choice Scarf',
    'Assault Vest', 'Focus Sash', 'Focus Band', 'Rocky Helmet', 'Heavy-Duty Boots',
    'Weakness Policy', 'Eviolite', 'Black Sludge', 'Air Balloon', 'Light Clay',
    'Mental Herb', 'White Herb', 'Power Herb', 'Safety Goggles', 'Wide Lens',
    'Zoom Lens', 'Scope Lens', "King's Rock", 'Quick Claw', 'Bright Powder',
    'Expert Belt', 'Muscle Band', 'Wise Glasses', 'Metronome', 'Shell Bell',
    'Grip Claw', 'Binding Band', 'Terrain Extender', 'Damp Rock', 'Heat Rock',
    'Icy Rock', 'Smooth Rock', 'Utility Umbrella', 'Protective Pads',
    'Clear Amulet', 'Covert Cloak', 'Loaded Dice', 'Mirror Herb',
    'Booster Energy', 'Room Service', 'Blunder Policy', 'Throat Spray',
    'Adrenaline Orb', 'Sitrus Berry', 'Lum Berry', 'Chesto Berry', 'Oran Berry',
    'Custap Berry', 'Occa Berry', 'Passho Berry', 'Wacan Berry', 'Rindo Berry',
    'Yache Berry', 'Chople Berry', 'Roseli Berry', 'Charcoal', 'Mystic Water',
    'Grassy Seed', 'Electric Seed', 'Misty Seed', 'Psychic Seed',
    'Magnet', 'Miracle Seed', 'Never-Melt Ice', 'Black Belt', 'Poison Barb',
    'Soft Sand', 'Sharp Beak', 'Twisted Spoon', 'Silver Powder', 'Hard Stone',
    'Spell Tag', 'Dragon Fang', 'Black Glasses', 'Metal Coat', 'Silk Scarf'
];

function emptyDamageSlot() {
    return {
        pokemon: null,
        natureKey: 'hardy',
        sp: { hp: 0, attack: 0, defense: 0, 'special-attack': 0, 'special-defense': 0, speed: 0 },
        stages: { attack: 0, defense: 0, 'special-attack': 0, 'special-defense': 0, speed: 0 },
        // PS actuales en batalla. null = vida llena (sigue al PS máximo si cambian
        // los puntos de HP). Solo afecta a cuántos golpes hacen falta para matar.
        currentHp: null,
        // Estado mayor del Pokémon: '' | 'burn' | 'paralysis' | 'poison' | 'toxic'.
        status: '',
        abilityName: null,
        item: '',
        // Unburden: el usuario "quitó" el objeto a mano (botón). Estado derivado,
        // no borra slot.item, así que se puede deshacer.
        itemLost: false,
        searchTerm: '',
        abilitiesInfo: null,
        // Índice del set curado (de POPULAR_SET_ENTRIES) aplicado a este slot.
        // null = configuración manual/custom. Se usa solo para que el selector
        // muestre la opción correcta; no afecta el cálculo de daño.
        setIndex: null,
        moves: Array.from({ length: DAMAGE_MOVE_COUNT }, () => ({ name: '', isCrit: false }))
    };
}

let damageSlots = Array.from({ length: DAMAGE_SLOT_COUNT }, emptyDamageSlot);

// ===== Saved team (Phase 4): up to 6 fully-configured Pokémon per slot =====
// Lets the user set up a Pokémon once (ability, item, nature, SP, moves) and
// reuse it instantly in THAT SAME slot, instead of re-searching and
// re-configuring it every time. Each of the two damage slots keeps its own
// separate roster of up to 6. Lives only in this browser tab/session.
const MAX_TEAM_SIZE = 6;
let savedTeams = Array.from({ length: DAMAGE_SLOT_COUNT }, () => []);
let teamEntryCounter = 0;


// ===== Modo Random de la calculadora de daño =====
// La calculadora tiene dos "modos" que comparten TODA la lógica de cálculo:
//   - 'champions': Pokémon Champions (Reg M-C). Sin legendarios/míticos, solo
//     evoluciones finales, y cada Pokémon solo puede usar sus propios
//     movimientos y habilidades.
//   - 'random': sin restricciones. Entra cualquier Pokémon (legendarios,
//     míticos, Megas, formas alternativas, pre-evoluciones) y cualquier
//     Pokémon puede tener CUALQUIER movimiento y CUALQUIER habilidad.
// Cada modo guarda su propio estado (Pokémon elegidos, campo, equipos
// guardados), así que al cambiar de solapa no se pisan entre sí.
let damageMode = 'champions';
const damageModeStash = { champions: null, random: null };

function createDamageField() {
    return {
        format: 'doubles',
        terrain: 'none',
        weather: 'none',
        fairyAura: false,
        gravity: false,
        trickRoom: false,
        sides: [emptyFieldSide(), emptyFieldSide()]
    };
}

// Listas completas de movimientos y habilidades, se piden una sola vez la
// primera vez que se entra al modo Random.
const randomData = {
    moves: [],
    abilities: [],
    moveMap: {},
    abilityMap: {},
    loaded: false,
    loading: false
};

async function ensureRandomDataLoaded() {
    if (randomData.loaded || randomData.loading) return;
    randomData.loading = true;

    try {
        const [movesData, abilitiesData] = await Promise.all([
            fetch('https://pokeapi.co/api/v2/move?limit=3000').then((res) => res.json()),
            fetch('https://pokeapi.co/api/v2/ability?limit=1000').then((res) => res.json())
        ]);

        randomData.moves = movesData.results
            .map((entry) => ({ name: entry.name, url: entry.url }))
            .sort((a, b) => a.name.localeCompare(b.name));
        randomData.abilities = abilitiesData.results
            .map((entry) => ({ name: entry.name, url: entry.url }))
            .sort((a, b) => a.name.localeCompare(b.name));

        randomData.moveMap = {};
        randomData.moves.forEach((move) => { randomData.moveMap[move.name] = move; });
        randomData.abilityMap = {};
        randomData.abilities.forEach((ability) => { randomData.abilityMap[ability.name] = ability; });

        randomData.loaded = true;
    } catch (error) {
        // Si falla la carga, el modo Random sigue funcionando con los
        // movimientos/habilidades propios de cada Pokémon, y reintenta la
        // próxima vez que se entre a la solapa.
    } finally {
        randomData.loading = false;
    }

    if (randomData.loaded && damageMode === 'random') {
        renderDamageCalc();
    }
}

// Devuelve la referencia {name, url} de un movimiento para un Pokémon.
// En modo Champions solo vale lo que está en su lista de movimientos; en modo
// Random vale cualquier movimiento de la lista completa.
function findMoveRef(pokemon, moveName) {
    if (!pokemon || !moveName) return undefined;
    const own = pokemon.moves.find((m) => m.name === moveName);
    if (own) return own;
    if (damageMode === 'random' && randomData.loaded) {
        return randomData.moveMap[moveName];
    }
    return undefined;
}

function findAbilityRef(pokemon, abilityName) {
    if (!pokemon || !abilityName) return undefined;
    const own = pokemon.abilities.find((a) => a.name === abilityName);
    if (own) return own;
    if (damageMode === 'random' && randomData.loaded) {
        return randomData.abilityMap[abilityName];
    }
    return undefined;
}

const DAMAGE_MODE_TEXT = {
    champions: null, // se completa al cargar con el texto original del HTML
    random: {
        title: 'Random Damage Calculator',
        hint: 'No restrictions: any Pokémon (legendaries, mythicals, Megas, alternate forms and pre-evolutions), any move and any ability on any Pokémon. Stats still use the level 50 / Stat Points system, and everything else works the same as the Champions calculator.'
    }
};

function setDamageMode(mode) {
    if (mode === damageMode) return;

    damageModeStash[damageMode] = {
        slots: damageSlots,
        teams: savedTeams,
        field: damageField,
        abilityDriven: abilityDrivenField
    };

    damageMode = mode;
    const next = damageModeStash[mode];
    if (next) {
        damageSlots = next.slots;
        savedTeams = next.teams;
        damageField = next.field;
        abilityDrivenField = next.abilityDriven;
    } else {
        damageSlots = Array.from({ length: DAMAGE_SLOT_COUNT }, emptyDamageSlot);
        savedTeams = Array.from({ length: DAMAGE_SLOT_COUNT }, () => []);
        damageField = createDamageField();
        abilityDrivenField = { weather: false, terrain: false };
    }

    applyDamageModeTexts();
    renderDamageFieldPanel();

    if (mode === 'random') {
        ensureRandomDataLoaded();
    }
}

function applyDamageModeTexts() {
    const titleEl = document.getElementById('damageTitle');
    const hintEl = document.getElementById('damageHint');
    if (!titleEl || !hintEl) return;

    if (!DAMAGE_MODE_TEXT.champions) {
        DAMAGE_MODE_TEXT.champions = { title: titleEl.textContent, hint: hintEl.textContent };
    }
    const text = DAMAGE_MODE_TEXT[damageMode];
    titleEl.textContent = text.title;
    hintEl.textContent = text.hint;
}

// Opciones del <select> de habilidades. En Champions son solo las del
// Pokémon; en Random van primero las suyas y después todas las demás.
function damageAbilityOptionsHtml(slot, pokemon, selected) {
    const optionFor = (name, label) =>
        `<option value="${name}" ${selected === name ? 'selected' : ''}>${label}</option>`;

    const ownHtml = pokemon.abilities.map((a) => {
        const info = slot.abilitiesInfo && slot.abilitiesInfo[a.name];
        const label = info ? info.name : capitalizeWords(a.name);
        return optionFor(a.name, `${label}${a.isHidden ? ' (Hidden)' : ''}`);
    }).join('');

    if (damageMode !== 'random') return ownHtml;

    const ownNames = new Set(pokemon.abilities.map((a) => a.name));
    let othersHtml = '';

    if (randomData.loaded) {
        othersHtml = randomData.abilities
            .filter((a) => !ownNames.has(a.name))
            .map((a) => optionFor(a.name, capitalizeWords(a.name)))
            .join('');
    } else {
        othersHtml = '<option value="" disabled>Loading all abilities…</option>';
        if (selected && !ownNames.has(selected)) {
            othersHtml = optionFor(selected, capitalizeWords(selected)) + othersHtml;
        }
    }

    return `
        <optgroup label="${pokemon.name}'s abilities">${ownHtml}</optgroup>
        <optgroup label="All other abilities">${othersHtml}</optgroup>
    `;
}

// Las opciones "todos los demás movimientos" son las mismas para los 4
// selectores de un slot, así que se arman una sola vez por render.
function buildRandomOtherMovesHtml(pokemon) {
    if (damageMode !== 'random' || !randomData.loaded) return '';
    const ownNames = new Set(pokemon.moves.map((m) => m.name));
    return randomData.moves
        .filter((m) => !ownNames.has(m.name))
        .map((m) => `<option value="${m.name}">${capitalizeWords(m.name)}</option>`)
        .join('');
}

function damageMoveOptionsHtml(pokemon, selected, otherMovesHtml) {
    const ownHtml = pokemon.moves.map((m) => `
        <option value="${m.name}" ${selected === m.name ? 'selected' : ''}>${capitalizeWords(m.name)}</option>
    `).join('');

    if (damageMode !== 'random') return ownHtml;

    const isOwn = pokemon.moves.some((m) => m.name === selected);
    let othersHtml = otherMovesHtml;

    if (!randomData.loaded) {
        othersHtml = '<option value="" disabled>Loading all moves…</option>';
        if (selected && !isOwn) {
            othersHtml = `<option value="${selected}" selected>${capitalizeWords(selected)}</option>` + othersHtml;
        }
    } else if (selected && !isOwn) {
        othersHtml = othersHtml.replace(`value="${selected}">`, `value="${selected}" selected>`);
    }

    return `
        <optgroup label="${pokemon.name}'s moves">${ownHtml}</optgroup>
        <optgroup label="All other moves">${othersHtml}</optgroup>
    `;
}

function saveSlotToTeam(index) {
    const slot = damageSlots[index];
    const team = savedTeams[index];
    if (!slot.pokemon || team.length >= MAX_TEAM_SIZE) return;

    teamEntryCounter += 1;
    team.push({
        id: teamEntryCounter,
        // Deep copy so later edits to the live slot never touch the saved snapshot.
        snapshot: JSON.parse(JSON.stringify(slot))
    });

    renderDamageCalc();
}

function loadTeamEntryIntoSlot(index, entryId) {
    const entry = savedTeams[index].find((item) => item.id === entryId);
    if (!entry) return;

    damageSlots[index] = JSON.parse(JSON.stringify(entry.snapshot));
    syncAbilityFieldEffects();
    renderDamageCalc();
}

function deleteTeamEntry(index, entryId) {
    const team = savedTeams[index];
    const pos = team.findIndex((item) => item.id === entryId);
    if (pos === -1) return;

    team.splice(pos, 1);
    renderDamageCalc();
}

function clearTeam(index) {
    if (savedTeams[index].length === 0) return;
    if (!confirm('¿Eliminar los 6 Pokémon guardados de este equipo?')) return;

    savedTeams[index] = [];
    renderDamageCalc();
}

// Sprite-only roster for one slot, rendered as the very last thing in that
// slot's column (both when a Pokémon is selected and while searching).
function renderDamageTeamPanelHtml(index, options = {}) {
    const team = savedTeams[index];
    if (options.hideWhenEmpty && team.length === 0) return '';

    const thumbs = team.map((entry) => {
        const pokemon = entry.snapshot.pokemon;
        return `
            <div class="damage-team-thumb-wrap" data-team-load="${entry.id}" data-dmg-slot="${index}" title="Cargar ${pokemon.name}">
                <img class="damage-team-thumb" src="${pokemon.image}" alt="${pokemon.name}" />
                <button type="button" class="damage-team-delete" data-team-delete="${entry.id}" data-dmg-slot="${index}" aria-label="Eliminar ${pokemon.name}" title="Eliminar">×</button>
            </div>
        `;
    }).join('');

    return `
        <div class="damage-team-panel">
            <div class="damage-team-header">
                <span>Equipo</span>
                <span class="damage-team-count">${team.length}/${MAX_TEAM_SIZE}</span>
            </div>
            <div class="damage-team-list">
                ${thumbs}
                ${team.length > 0 ? `<button type="button" class="damage-team-clear-all" data-clear-team="${index}" aria-label="Eliminar los 6 del equipo" title="Eliminar todo el equipo">🗑</button>` : ''}
                ${team.length === 0 ? '<p class="damage-team-empty">Guardá Pokémon con 💾 para cargarlos acá al instante.</p>' : ''}
            </div>
            ${team.length > 0 ? `
                <div class="damage-team-footer">
                    <button type="button" class="damage-team-export" data-export-team="${index}">📋 Copiar equipo</button>
                    <span class="damage-team-export-status" data-export-status="${index}"></span>
                </div>
            ` : ''}
        </div>
    `;
}

const EV_STAT_LABELS = { hp: 'HP', attack: 'Atk', defense: 'Def', 'special-attack': 'SpA', 'special-defense': 'SpD', speed: 'Spe' };

// Vuelve a armar el texto tipo Showdown a partir de un slot guardado, con el
// mismo formato que ya entiende el importador de más abajo.
function exportSlotSnapshotToText(snapshot) {
    const pokemon = snapshot.pokemon;
    const lines = [];

    lines.push(snapshot.item ? `${pokemon.name} @ ${snapshot.item}` : pokemon.name);

    if (snapshot.abilityName) {
        const info = snapshot.abilitiesInfo && snapshot.abilitiesInfo[snapshot.abilityName];
        lines.push(`Ability: ${info ? info.name : capitalizeWords(snapshot.abilityName)}`);
    }

    const evParts = Object.entries(snapshot.sp)
        .filter(([, value]) => value > 0)
        .map(([key, value]) => `${value} ${EV_STAT_LABELS[key]}`);
    if (evParts.length > 0) {
        lines.push(`EVs: ${evParts.join(' / ')}`);
    }

    if (snapshot.natureKey && NATURE_LABELS_EN[snapshot.natureKey]) {
        lines.push(`${NATURE_LABELS_EN[snapshot.natureKey]} Nature`);
    }

    snapshot.moves.filter((move) => move.name).forEach((move) => {
        lines.push(`- ${capitalizeWords(move.name)}`);
    });

    return lines.join('\n');
}

function exportTeamToText(index) {
    return savedTeams[index].map((entry) => exportSlotSnapshotToText(entry.snapshot)).join('\n\n');
}

async function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (error) {
            // sigue al método de respaldo de abajo
        }
    }

    // Respaldo para navegadores/contextos donde la Clipboard API no está disponible.
    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textarea);
        return copied;
    } catch (error) {
        return false;
    }
}

// ===== Import / Export de sets en texto plano =====
// Lee sets en el formato típico de Showdown ("Pokémon @ Objeto", "Ability:",
// "EVs:", "Nature", "- Movimiento") y los agrega directo al equipo guardado
// (izquierdo o derecho), sin tener que buscar y configurar cada Pokémon a mano.

const EV_STAT_ABBR = { hp: 'hp', atk: 'attack', def: 'defense', spa: 'special-attack', spd: 'special-defense', spe: 'speed' };

let customSetsCounter = 0;
const customSets = [];

// Los sets guardados sí persisten entre visitas (a diferencia del equipo
// guardado por slot, que es intencionalmente temporal para esta sesión).
const CUSTOM_SETS_STORAGE_KEY = 'pokedexCustomSets';

function loadCustomSetsFromStorage() {
    try {
        const raw = localStorage.getItem(CUSTOM_SETS_STORAGE_KEY);
        if (!raw) return;

        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;

        parsed.forEach((set) => {
            if (set && typeof set.name === 'string' && typeof set.text === 'string') {
                customSetsCounter += 1;
                customSets.push({ id: customSetsCounter, name: set.name, text: set.text });
            }
        });
    } catch (error) {
        // localStorage no disponible (modo privado, etc.) o datos corruptos: seguimos sin sets guardados.
    }
}

function persistCustomSets() {
    try {
        localStorage.setItem(
            CUSTOM_SETS_STORAGE_KEY,
            JSON.stringify(customSets.map((set) => ({ name: set.name, text: set.text })))
        );
    } catch (error) {
        // Si falla (cuota llena, modo privado, etc.) no rompemos la app, solo no persiste.
    }
}

loadCustomSetsFromStorage();

function normalizeToSlug(value) {
    return value
        .toLowerCase()
        .replace(/'/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function parseOneSetBlock(block) {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) return null;

    let speciesName = lines[0];
    let itemName = '';
    const atIndex = speciesName.indexOf(' @ ');
    if (atIndex !== -1) {
        itemName = speciesName.slice(atIndex + 3).trim();
        speciesName = speciesName.slice(0, atIndex).trim();
    }

    // Nickname format "Nick (Species)" and gender markers "(M)"/"(F)".
    speciesName = speciesName.replace(/\s*\([MF]\)\s*$/i, '').trim();
    const nicknameMatch = speciesName.match(/\(([^)]+)\)\s*$/);
    if (nicknameMatch) speciesName = nicknameMatch[1].trim();

    let abilityName = '';
    let natureName = '';
    const evs = {};
    const moves = [];

    lines.slice(1).forEach((line) => {
        if (/^Ability:/i.test(line)) {
            abilityName = line.replace(/^Ability:/i, '').trim();
        } else if (/^EVs:/i.test(line)) {
            line.replace(/^EVs:/i, '').trim().split('/').forEach((chunk) => {
                const match = chunk.trim().match(/^(\d+)\s+(\S+)$/);
                if (match) evs[match[2].toLowerCase()] = Number(match[1]);
            });
        } else if (/Nature$/i.test(line)) {
            natureName = line.replace(/Nature$/i, '').trim();
        } else if (/^-\s*/.test(line)) {
            moves.push(line.replace(/^-\s*/, '').trim());
        }
    });

    return { speciesName, itemName, abilityName, natureName, evs, moves };
}

function parseChampionsSetText(text) {
    return text
        .split(/\r?\n\s*\r?\n/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map(parseOneSetBlock)
        .filter(Boolean);
}

function normalizeCompactName(value) {
    return (value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Busca una Mega de esta especie cuando el nombre exacto no matcheó. Hace
// falta para Megas que agregamos a mano y cuyo nombre real lleva una palabra
// extra (ej. "Mega Floette (Eternal)"): un set escrito como "Floette-Mega" o
// "Floette-Eternal-Mega" arma un nombre "esperado" (megafloette /
// megafloetteeternal) que nunca va a matchear exacto, pero sí es el
// comienzo del nombre real. Solo se usa si hay un único candidato: si dos
// Megas compartieran el mismo comienzo, adivinar mal sería peor que no adivinar.
function findMegaOfSpeciesByPrefix(baseCompact) {
    if (!baseCompact) return null;
    const candidates = allPokemons.filter((p) =>
        p.isMega && normalizeCompactName(p.name).startsWith(`mega${baseCompact}`));
    return candidates.length === 1 ? candidates[0] : null;
}

// Abreviaturas de Showdown para formas de género (Indeedee-F, Meowstic-M...):
// nuestra Pokédex las nombra "Especie (Female)"/"Especie (Male)", no "-F"/"-M".
function expandGenderSuffix(name) {
    if (/-f$/i.test(name)) return `${name.slice(0, -2)}-Female`;
    if (/-m$/i.test(name)) return `${name.slice(0, -2)}-Male`;
    return null;
}

function resolvePokemonForImport(speciesName, itemName) {
    const trimmedSpecies = speciesName.trim();
    const trimmedItem = (itemName || '').trim();
    const compactSpecies = normalizeCompactName(trimmedSpecies);

    // 1) El nombre ya viene con el sufijo "-Mega"/"-Mega-X"/"-Mega-Y"/"-Mega-Z"
    //    (la convención que usa Showdown al nombrar Megas).
    const megaSuffixMatch = trimmedSpecies.match(/^(.*)-mega(-x|-y|-z)?$/i);
    if (megaSuffixMatch) {
        const baseCompact = normalizeCompactName(megaSuffixMatch[1]);
        const suffix = megaSuffixMatch[2] ? megaSuffixMatch[2].slice(1).toLowerCase() : '';
        const wanted = `mega${baseCompact}${suffix}`;
        const match = allPokemons.find((p) => p.isMega && normalizeCompactName(p.name) === wanted);
        if (match) return match;

        const prefixMatch = findMegaOfSpeciesByPrefix(baseCompact);
        if (prefixMatch) return prefixMatch;
    }

    // 2) Tiene una Mega Piedra como objeto ("Salamencite", "Charizardite X"...).
    if (trimmedItem && /ite(\s*[xyz])?$/i.test(trimmedItem)) {
        const xyzMatch = trimmedItem.match(/\s([xyz])$/i);
        const suffix = xyzMatch ? xyzMatch[1].toLowerCase() : '';
        const wanted = `mega${compactSpecies}${suffix}`;
        const match = allPokemons.find((p) => p.isMega && normalizeCompactName(p.name) === wanted);
        if (match) return match;

        const prefixMatch = findMegaOfSpeciesByPrefix(compactSpecies);
        if (prefixMatch) return prefixMatch;
    }

    // 3) Coincidencia exacta (cubre también cuando ya escribiste "Mega Salamence").
    const exact = allPokemons.find((p) => normalizeCompactName(p.name) === compactSpecies);
    if (exact) return exact;

    // 3b) Coincidencia exacta contra el slug crudo de la PokeAPI (ej.
    //     "arcanine-hisui", "ninetales-alola", "darmanitan-galar-zen"). Hace
    //     falta como paso aparte del punto 3: el nombre que mostramos en la
    //     app reordena la región antes de la especie ("Hisuian Arcanine",
    //     "Alolan Ninetales"), mientras que Showdown la escribe como sufijo
    //     ("Arcanine-Hisui", "Ninetales-Alola") — comparar contra ese nombre
    //     reordenado nunca iba a matchear. El slug crudo no se reordena, así
    //     que sirve de puente entre los dos formatos.
    const exactBySlug = allPokemons.find((p) => p.slug && normalizeCompactName(p.slug) === compactSpecies);
    if (exactBySlug) return exactBySlug;

    // 3c) Especies con género donde Showdown escribe solo "Basculegion" (o
    //     "Indeedee", "Meowstic"...) para la forma macho, pero PokeAPI/esta app
    //     la nombra "Basculegion-male" / "Indeedee (Male)". Sin este paso el set
    //     nunca encontraba a su Pokémon y no aparecía en Popular Sets.
    const maleDefault = allPokemons.find((p) => !p.isMega && normalizeCompactName(p.name) === `${compactSpecies}male`);
    if (maleDefault) return maleDefault;

    // 4) Abreviatura de género ("Indeedee-F" -> "Indeedee (Female)", "Meowstic-M" -> "Meowstic (Male)").
    const genderExpanded = expandGenderSuffix(trimmedSpecies);
    if (genderExpanded) {
        const genderCompact = normalizeCompactName(genderExpanded);
        const genderMatch = allPokemons.find((p) => normalizeCompactName(p.name) === genderCompact);
        if (genderMatch) return genderMatch;
    }

    // 5) Si pedía una Mega puntual que no está cargada, al menos devolvemos la
    //    especie base en vez de fallar del todo.
    if (megaSuffixMatch) {
        const baseCompact = normalizeCompactName(megaSuffixMatch[1]);
        const baseMatch = allPokemons.find((p) => !p.isMega && !p.isVariant && normalizeCompactName(p.name) === baseCompact);
        if (baseMatch) return baseMatch;
    }

    // 6) Último recurso: probamos solo con lo que hay antes del primer guion
    //    (p. ej. una forma regional/de género que no reconocimos), para no
    //    fallar del todo — mejor cargar la especie base que nada.
    const baseOnlyCompact = normalizeCompactName(trimmedSpecies.split('-')[0]);

    // 6a) Pero si el set traía una Mega Piedra, la especie base es casi siempre
    //     la respuesta equivocada. Pasaba con "Floette-Eternal @ Floettite": el
    //     paso 2 busca el nombre exacto "megafloetteeternal" y, si esa forma no
    //     estaba cargada todavía, se caía hasta acá y devolvía la Floette común.
    //     Antes de eso, probamos con cualquier Mega de la misma especie.
    if (trimmedItem && /ite(\s*[xyz])?$/i.test(trimmedItem)) {
        const megaOfSpecies = allPokemons.find((p) =>
            p.isMega && normalizeCompactName(p.name).startsWith(`mega${baseOnlyCompact}`));
        if (megaOfSpecies) return megaOfSpecies;
    }

    const baseOnlyMatch = allPokemons.find((p) => !p.isMega && !p.isVariant && normalizeCompactName(p.name) === baseOnlyCompact);
    if (baseOnlyMatch) return baseOnlyMatch;

    return null;
}

function buildSlotFromParsedSet(parsed) {
    const skipped = [];
    const pokemon = resolvePokemonForImport(parsed.speciesName, parsed.itemName);
    if (!pokemon) {
        return { slot: null, skipped: [`${parsed.speciesName} (not found)`] };
    }

    const slot = emptyDamageSlot();
    slot.pokemon = pokemon;
    applyEntryStages(slot, null, pokemon);

    const abilitySlug = normalizeToSlug(parsed.abilityName || '');
    const matchedAbility = findAbilityRef(pokemon, abilitySlug);
    slot.abilityName = matchedAbility ? matchedAbility.name : (pokemon.abilities[0] && pokemon.abilities[0].name);
    if (parsed.abilityName && !matchedAbility) {
        skipped.push(`${parsed.speciesName}: ability "${parsed.abilityName}" not found, used the first available`);
    }

    if (!pokemon.isMega && parsed.itemName) {
        slot.item = parsed.itemName;
    }

    const natureKey = parsed.natureName.toLowerCase();
    if (NATURES[natureKey]) slot.natureKey = natureKey;

    Object.entries(parsed.evs).forEach(([abbr, value]) => {
        const statKey = EV_STAT_ABBR[abbr];
        if (statKey) slot.sp[statKey] = Math.max(0, Math.min(32, value));
    });

    parsed.moves.slice(0, DAMAGE_MOVE_COUNT).forEach((moveName, moveIndex) => {
        const slug = normalizeToSlug(moveName);
        const matchedMove = findMoveRef(pokemon, slug);
        if (matchedMove) {
            slot.moves[moveIndex].name = matchedMove.name;
        } else {
            skipped.push(`${parsed.speciesName}: move "${moveName}" not found`);
        }
    });

    return { slot, skipped };
}

function importSetsIntoTeam(text, targetIndex) {
    const parsedSets = parseChampionsSetText(text);
    const skipped = [];
    let imported = 0;

    parsedSets.forEach((parsed) => {
        if (savedTeams[targetIndex].length >= MAX_TEAM_SIZE) {
            skipped.push(`${parsed.speciesName} (equipo lleno)`);
            return;
        }

        const { slot, skipped: slotSkipped } = buildSlotFromParsedSet(parsed);
        skipped.push(...slotSkipped);
        if (!slot) return;

        teamEntryCounter += 1;
        savedTeams[targetIndex].push({ id: teamEntryCounter, snapshot: JSON.parse(JSON.stringify(slot)) });
        imported += 1;
    });

    return { imported, skipped };
}

function renderCustomSetsList() {
    const list = document.getElementById('customSetsList');
    if (!list) return;

    list.innerHTML = customSets.length === 0
        ? '<p class="damage-team-empty">No guardaste ningún set todavía.</p>'
        : customSets.map((set) => `
            <div class="damage-custom-set-chip" data-load-custom-set="${set.id}" title="Cargar en el cuadro de texto">
                <span>${set.name}</span>
                <button type="button" class="damage-custom-set-delete" data-delete-custom-set="${set.id}" aria-label="Eliminar ${set.name}" title="Eliminar">×</button>
            </div>
        `).join('');
}

function renderDamageImportPanel() {
    const panel = document.getElementById('damageImportPanel');
    if (!panel) return;

    panel.innerHTML = `
        <h3>Importar / Exportar equipos</h3>
        <p class="comparator-hint">Pegá uno o más sets en formato de texto y separá cada Pokémon con una línea en blanco.</p>

        <label class="comparator-field">
            Nombre del set
            <input type="text" id="customSetNameInput" placeholder="Mi set personalizado" />
        </label>

        <textarea id="customSetTextarea" class="damage-import-textarea" placeholder="Salamence @ Salamencite&#10;Ability: Intimidate&#10;EVs: 2 HP / 32 SpA / 32 Spe&#10;Timid Nature&#10;- Hyper Voice&#10;- Flamethrower&#10;- Draco Meteor&#10;- Protect"></textarea>

        <div class="damage-import-buttons-row">
            <button type="button" id="saveCustomSetBtn">Guardar</button>
            <button type="button" id="deleteAllCustomSetsBtn">Borrar todos los sets</button>
        </div>

        <div class="damage-import-saved-list" id="customSetsList"></div>

        <div class="damage-import-buttons-row">
            <button type="button" class="damage-import-primary" id="importLeftBtn">Importar al equipo izquierdo</button>
            <button type="button" class="damage-import-primary" id="importRightBtn">Importar al equipo derecho</button>
        </div>

        <p class="damage-import-status" id="damageImportStatus"></p>
    `;

    renderCustomSetsList();

    document.getElementById('saveCustomSetBtn').addEventListener('click', () => {
        const nameInput = document.getElementById('customSetNameInput');
        const textarea = document.getElementById('customSetTextarea');
        const name = nameInput.value.trim();
        const text = textarea.value.trim();
        if (!name || !text) return;

        const existing = customSets.find((set) => set.name.toLowerCase() === name.toLowerCase());
        if (existing) {
            existing.text = text;
        } else {
            customSetsCounter += 1;
            customSets.push({ id: customSetsCounter, name, text });
        }
        persistCustomSets();
        renderCustomSetsList();
    });

    document.getElementById('deleteAllCustomSetsBtn').addEventListener('click', () => {
        if (customSets.length === 0) return;
        if (!confirm('¿Borrar todos los sets guardados? Esta acción no se puede deshacer.')) return;
        customSets.length = 0;
        persistCustomSets();
        renderCustomSetsList();
    });

    document.getElementById('customSetsList').addEventListener('click', (event) => {
        const deleteBtn = event.target.closest('[data-delete-custom-set]');
        if (deleteBtn) {
            const id = Number(deleteBtn.dataset.deleteCustomSet);
            const pos = customSets.findIndex((set) => set.id === id);
            if (pos !== -1) customSets.splice(pos, 1);
            persistCustomSets();
            renderCustomSetsList();
            return;
        }

        const chip = event.target.closest('[data-load-custom-set]');
        if (chip) {
            const id = Number(chip.dataset.loadCustomSet);
            const set = customSets.find((s) => s.id === id);
            if (set) {
                document.getElementById('customSetNameInput').value = set.name;
                document.getElementById('customSetTextarea').value = set.text;
            }
        }
    });

    function runImport(targetIndex, label) {
        const text = document.getElementById('customSetTextarea').value;
        const status = document.getElementById('damageImportStatus');
        if (!text.trim()) {
            status.textContent = 'Pegá al menos un set antes de importar.';
            return;
        }

        if (!pokemonDataReady) {
            status.textContent = 'Todavía se están cargando las Megas y formas alternativas, esperá unos segundos e intentá de nuevo.';
            return;
        }

        const { imported, skipped } = importSetsIntoTeam(text, targetIndex);
        renderDamageCalc();

        const parts = [];
        if (imported > 0) parts.push(`Se importaron ${imported} Pokémon al ${label}.`);
        if (skipped.length > 0) parts.push(`No se pudieron cargar del todo: ${skipped.join('; ')}.`);
        if (parts.length === 0) parts.push('No se encontró ningún set válido en el texto.');
        status.textContent = parts.join(' ');
    }

    document.getElementById('importLeftBtn').addEventListener('click', () => runImport(0, 'equipo izquierdo'));
    document.getElementById('importRightBtn').addEventListener('click', () => runImport(1, 'equipo derecho'));
}

// Same ability fetch + cache used by the Comparator (declared earlier in this file).
async function loadDamageAbilities(index, pokemon) {
    try {
        const infoList = await Promise.all(pokemon.abilities.map(getCachedAbilityInfo));
        const slot = damageSlots[index];
        if (!slot.pokemon || slot.pokemon.apiId !== pokemon.apiId) {
            return; // user swapped the Pokémon while this was loading
        }
        const infoByName = {};
        pokemon.abilities.forEach((ability, i) => {
            infoByName[ability.name] = infoList[i];
        });
        slot.abilitiesInfo = infoByName;
        renderDamageCalc();
    } catch (error) {
        // If translation fails, the ability name still shows without a tooltip.
    }
}

// ===== Semillas de terreno + Unburden =====
// Una semilla se consume apenas su terreno está activo: da +1 a una defensa y
// el Pokémon queda SIN objeto. Es un estado derivado (no se borra slot.item),
// así que si se quita el terreno, el objeto vuelve a aparecer.
const TERRAIN_SEEDS = {
    'Grassy Seed': { terrain: 'grassy', stat: 'defense' },
    'Electric Seed': { terrain: 'electric', stat: 'defense' },
    'Misty Seed': { terrain: 'misty', stat: 'special-defense' },
    'Psychic Seed': { terrain: 'psychic', stat: 'special-defense' }
};

function getSeedActivation(slot) {
    if (!slot || !slot.pokemon) return null;
    const seed = TERRAIN_SEEDS[slot.item];
    return seed && damageField.terrain === seed.terrain ? seed : null;
}

// Objeto que realmente tiene el Pokémon en el cálculo (vacío si ya se consumió).
function getEffectiveItem(slot) {
    if (slot.itemLost) return '';
    return getSeedActivation(slot) ? '' : (slot.item || '');
}

// ¿Perdió el objeto a mano? (solo tiene sentido si realmente tiene uno).
function isItemRemovedManually(slot) {
    return Boolean(slot && slot.itemLost && slot.item);
}

// Etapa real = etapa manual + el +1 de la semilla consumida (tope ±6).
function getEffectiveStage(slot, statKey) {
    let stage = (slot.stages && slot.stages[statKey]) || 0;
    const seed = getSeedActivation(slot);
    if (seed && seed.stat === statKey) stage += 1;
    return Math.max(-6, Math.min(6, stage));
}

// Unburden se activa al perder el objeto (hoy: semilla consumida).
function isUnburdenActive(slot) {
    return Boolean(slot && slot.pokemon && slot.abilityName === 'unburden'
        && (getSeedActivation(slot) || isItemRemovedManually(slot)));
}

function updateDamageSeedInfo(index) {
    const slot = damageSlots[index];
    const noteEl = document.querySelector(`[data-dmg-seed-note="${index}"]`);
    if (!slot || !slot.pokemon) {
        if (noteEl) noteEl.innerHTML = '';
        return;
    }
    STAT_KEYS.forEach((key) => {
        const cell = document.querySelector(`[data-dmg-computed="${index}-${key}"]`);
        if (cell) cell.textContent = computeBattleStat(slot.pokemon, slot, key);
        // El contador de etapas también refleja el +1 de la semilla.
        const stageSel = document.querySelector(`.dmg-stage-select[data-dmg-slot="${index}"][data-stat="${key}"]`);
        if (stageSel) stageSel.value = String(getEffectiveStage(slot, key));
    });
    // Botón "Remove item" para Pokémon con Unburden que tienen objeto.
    const btn = document.querySelector(`.dmg-unburden-btn[data-dmg-slot="${index}"]`);
    if (btn) {
        const show = slot.abilityName === 'unburden' && !slot.pokemon.isMega && Boolean(slot.item);
        const seedUsed = Boolean(getSeedActivation(slot));
        btn.classList.toggle('hidden', !show);
        btn.classList.toggle('active', slot.itemLost && !seedUsed);
        btn.disabled = seedUsed;
        btn.textContent = seedUsed
            ? `${slot.item} already consumed`
            : (slot.itemLost ? `Restore ${slot.item}` : `Remove ${slot.item} (Unburden)`);
    }

    if (!noteEl) return;
    const seed = getSeedActivation(slot);
    const lines = [];
    if (seed) lines.push(`${slot.item} consumed: ${translateStatName(seed.stat)} +1 (item lost)`);
    else if (isItemRemovedManually(slot)) lines.push(`${slot.item} removed: item has no effect`);
    if (isUnburdenActive(slot)) lines.push('Unburden: Speed ×2 (+2 stages)');
    noteEl.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
}

function computeBattleStat(pokemon, slot, statKey) {
    const realStat = computeChampionsStat(pokemon, slot, statKey);
    if (statKey === 'hp') {
        return realStat;
    }
    return Math.floor(realStat * stageMultiplier(getEffectiveStage(slot, statKey)));
}

// ===== Damage Calculator — Phase 3: actual damage math =====
// Implements the Champions/Gen 9-style damage formula (Reg M-C):
//   Damage = floor(floor(floor(2*Level/5+2) * Power * Atk/Def) / 50 + 2) * Modifiers
// Level is always 50. Modifiers = spread * weather * crit * STAB * type * terrain
// * items * abilities * screens * berries, applied as one product, then the
// 85-100% random roll is applied per-instance to get the min/max damage range.
// This covers the mechanics that matter for a KO-chance calculator (STAB, type
// effectiveness, weather/terrain, screens, stat stages, crits, common held items,
// and the most relevant competitive abilities). It intentionally does not model
// every single niche interaction (turn order dependent abilities like Analytic,
// multi-turn charge moves, Counter/Mirror Coat, contact-based abilities, etc.).

const TYPE_CHART = {
    normal: { rock: 0.5, ghost: 0, steel: 0.5 },
    fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
    water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
    electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
    grass: { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
    ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
    fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: 0.5 },
    poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
    ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
    flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
    psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
    bug: { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5, fairy: 0.5 },
    rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
    ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
    dragon: { dragon: 2, steel: 0.5, fairy: 0 },
    dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
    steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
    fairy: { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 }
};

function getTypeEffectiveness(moveType, defenderTypeSlugs) {
    const chart = TYPE_CHART[moveType] || {};
    return defenderTypeSlugs.reduce((mult, t) => mult * (chart[t] !== undefined ? chart[t] : 1), 1);
}

// Items that boost a matching move type by 1.2x
const TYPE_BOOST_ITEMS = {
    'Charcoal': 'fire', 'Mystic Water': 'water', 'Magnet': 'electric', 'Miracle Seed': 'grass',
    'Never-Melt Ice': 'ice', 'Black Belt': 'fighting', 'Poison Barb': 'poison', 'Soft Sand': 'ground',
    'Sharp Beak': 'flying', 'Twisted Spoon': 'psychic', 'Silver Powder': 'bug', 'Hard Stone': 'rock',
    'Spell Tag': 'ghost', 'Dragon Fang': 'dragon', 'Black Glasses': 'dark', 'Metal Coat': 'steel',
    'Silk Scarf': 'normal'
};

// Type-resist berries: halve one super-effective hit of the matching type
const TYPE_RESIST_BERRIES = {
    'Occa Berry': 'fire', 'Passho Berry': 'water', 'Wacan Berry': 'electric', 'Rindo Berry': 'grass',
    'Yache Berry': 'ice', 'Chople Berry': 'fighting', 'Roseli Berry': 'fairy'
};

// Non-exhaustive move lists used by move-category abilities (Iron Fist, Strong
// Jaw, Mega Launcher, Punk Rock). Good enough coverage for common VGC moves.
const PUNCHING_MOVES = ['ice-punch', 'fire-punch', 'thunder-punch', 'mach-punch', 'bullet-punch', 'drain-punch', 'focus-punch', 'dynamic-punch', 'mega-punch', 'meteor-mash', 'sky-uppercut', 'power-up-punch', 'plasma-fists', 'double-iron-bash', 'hammer-arm', 'comet-punch', 'shadow-punch'];
const BITING_MOVES = ['bite', 'crunch', 'fire-fang', 'ice-fang', 'thunder-fang', 'poison-fang', 'fishious-rend', 'jaw-lock', 'psychic-fangs', 'hyper-fang'];
const PULSE_MOVES = ['water-pulse', 'dragon-pulse', 'dark-pulse', 'aura-sphere', 'origin-pulse', 'terrain-pulse'];
const SOUND_MOVES = ['boomburst', 'hyper-voice', 'round', 'echoed-voice', 'snarl', 'bug-buzz', 'disarming-voice', 'clanging-scales', 'clangorous-soul', 'overdrive', 'alluring-voice', 'psychic-noise', 'torch-song'];

// Moves whose damage doesn't use the standard power formula.
const FIXED_DAMAGE_MOVES = { 'seismic-toss': 'level', 'night-shade': 'level', 'sonic-boom': 20, 'dragon-rage': 40 };

// Movimientos que hacen contacto físico. Se usa para calcular el daño que
// devuelven habilidades como Rough Skin o Iron Barbs cuando el atacante toca
// al rival. Lista curada a mano (la PokeAPI no expone esta bandera).
const CONTACT_MOVES = [
    'pound', 'karate-chop', 'double-slap', 'comet-punch', 'mega-punch', 'pay-day', 'fire-punch', 'ice-punch',
    'thunder-punch', 'scratch', 'vice-grip', 'headbutt', 'horn-attack', 'fury-attack', 'horn-drill', 'tackle',
    'body-slam', 'wrap', 'take-down', 'thrash', 'double-edge', 'bind', 'slam', 'stomp', 'double-kick', 'jump-kick',
    'rolling-kick', 'sand-attack', 'headbutt', 'mega-kick', 'low-kick', 'counter', 'seismic-toss', 'strength',
    'petal-dance', 'fire-spin', 'rock-throw', 'bone-club', 'skull-bash', 'tackle', 'wing-attack', 'fly',
    'peck', 'drill-peck', 'submission', 'low-sweep', 'high-jump-kick', 'glare', 'poison-tail', 'lick',
    'smog', 'bite', 'crunch', 'thrash', 'disable', 'twineedle', 'pin-missile', 'super-fang', 'slash', 'flail',
    'struggle', 'thief', 'covet', 'rock-smash', 'faint-attack', 'feint-attack', 'outrage', 'giga-drain',
    'endure', 'false-swipe', 'rollout', 'ice-ball', 'zap-cannon', 'return', 'frustration', 'dynamic-punch',
    'megahorn', 'dragon-breath', 'dragon-claw', 'dragon-rush', 'dragon-tail', 'dual-chop', 'dual-wingbeat',
    'earthquake', 'extreme-speed', 'facade', 'fake-out', 'false-swipe', 'feint', 'fire-fang', 'fire-lash',
    'flame-charge', 'flame-wheel', 'flare-blitz', 'floaty-fall', 'focus-punch', 'force-palm', 'fury-cutter',
    'fury-swipes', 'gunk-shot', 'gyro-ball', 'hammer-arm', 'head-charge', 'head-smash', 'heart-stamp',
    'horn-leech', 'ice-fang', 'iron-head', 'iron-tail', 'knock-off', 'leaf-blade', 'leech-life', 'liquidation',
    'mach-punch', 'mat-block', 'meteor-mash', 'night-slash', 'payback', 'phantom-force', 'play-rough',
    'poison-fang', 'poison-jab', 'power-trip', 'power-up-punch', 'psycho-cut', 'pursuit', 'quick-attack',
    'razor-shell', 'revenge', 'reversal', 'rock-climb', 'rock-slide', 'sacred-sword', 'seed-bomb', 'shadow-claw',
    'shadow-force', 'shadow-punch', 'shadow-sneak', 'sky-attack', 'sky-uppercut', 'smart-strike', 'spark',
    'spirit-break', 'steel-wing', 'stomping-tantrum', 'stone-edge', 'storm-throw', 'sucker-punch', 'superpower',
    'surging-strikes', 'throat-chop', 'thunder-fang', 'trailblaze', 'trop-kick', 'u-turn', 'volt-tackle',
    'waterfall', 'wave-crash', 'wicked-blow', 'wild-charge', 'wood-hammer', 'x-scissor', 'zen-headbutt',
    'zing-zap', 'aqua-jet', 'aqua-tail', 'assurance', 'astonish', 'avalanche', 'baby-doll-eyes', 'bide',
    'bounce', 'brave-bird', 'brick-break', 'brutal-swing', 'bug-bite', 'bulk-up', 'circle-throw', 'close-combat',
    'confuse-ray', 'constrict', 'cross-chop', 'cross-poison', 'crush-claw', 'crush-grip', 'defog', 'dig',
    'dive', 'double-hit', 'double-iron-bash', 'drain-punch', 'draining-kiss', 'aerial-ace', 'ancient-power',
    'psyshock', 'plasma-fists', 'poltergeist', 'ice-hammer', 'icicle-crash', 'accelerock', 'acrobatics',
    'clamp', 'attack-order', 'behemoth-bash', 'behemoth-blade', 'body-press', 'branch-poke', 'ceaseless-edge',
    'darkest-lariat', 'double-shock', 'drum-beating', 'expanding-force', 'facade', 'first-impression',
    'flip-turn', 'headlong-rush', 'jaw-lock', 'jet-punch', 'last-resort', 'mystical-fire', 'obstruct',
    'octazooka', 'pika-papow', 'pounce', 'psyblade', 'raging-bull', 'raging-fury', 'retaliate', 'ruination',
    'scale-shot', 'shell-side-arm', 'skitter-smack', 'solar-blade', 'spectral-thief', 'spirit-shackle',
    'stored-power', 'tackle', 'temper-flare', 'thunderous-kick', 'triple-axel', 'triple-kick', 'tri-attack',
    'vine-whip', 'vital-throw', 'wring-out'
];

// Habilidades que devuelven daño directo al atacante cuando lo toca (fracción
// de la vida máxima del atacante). No incluye habilidades que solo aplican
// estados (ej. Static, Flame Body) porque esas no restan HP.
const CONTACT_DAMAGE_ABILITIES = {
    'rough-skin': 1 / 8,
    'iron-barbs': 1 / 8
};

// Fracción de retroceso (sobre el daño infligido) para movimientos que se
// sabe que tienen retroceso. Sirve de respaldo para cuando el campo
// "meta.drain" de la PokeAPI viene vacío para un movimiento (pasa con
// algunos movimientos agregados en generaciones más recientes, como
// Wave Crash). Si la API sí trae el dato, ese tiene prioridad.
const RECOIL_MOVES = {
    'brave-bird': 1 / 3,
    'double-edge': 1 / 3,
    'flare-blitz': 1 / 3,
    'head-charge': 1 / 4,
    'head-smash': 1 / 2,
    'light-of-ruin': 1 / 2,
    'chloroblast': 1 / 2,
    'steel-beam': 1 / 2,
    'submission': 1 / 4,
    'take-down': 1 / 4,
    'volt-tackle': 1 / 3,
    'wave-crash': 1 / 3,
    'wild-charge': 1 / 4,
    'wood-hammer': 1 / 3,
    'struggle': 1 / 4
};

// IDs de la Pokédex Nacional de especies Legendarias, Singulares (Míticas) y
// Míticas. Se usa una lista fija (curada a mano) en vez de pedirle el flag
// a cada especie por separado, porque son cientos de llamadas a la API y
// esta clasificación no cambia para los Pokémon ya existentes. Si sale un
// juego nuevo con Legendarios/Singulares nuevos, hay que sumar sus IDs acá.
const LEGENDARY_MYTHICAL_SPECIES_IDS = new Set([
    144, 145, 146, 150, 151,
    243, 244, 245, 249, 250, 251,
    377, 378, 379, 380, 381, 382, 383, 384, 385, 386,
    480, 481, 482, 483, 484, 485, 486, 487, 488, 490, 491, 492, 493,
    494, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649,
    716, 717, 718, 719, 720, 721,
    772, 773, 785, 786, 787, 788, 789, 790, 791, 792, 800, 801, 802, 807, 808, 809,
    888, 889, 890, 891, 892, 893, 894, 895, 896, 897, 898, 905,
    1001, 1002, 1003, 1004, 1005, 1006, 1014, 1017, 1025
]);

// Legendarios que la Regulación M-D de Pokémon Champions SÍ permite. Se
// excluyen de la lista de arriba SOLO para la calculadora de daño de
// Champions; el resto de los Legendarios/Míticos sigue sin entrar.
// Como las Megas comparten la especie con su forma base, Mega Heatran, Mega
// Latios y Mega Latias quedan habilitadas junto con sus formas normales.
const REGULATION_MD_ALLOWED_SPECIES_IDS = new Set([
    377, // Regirock
    378, // Regice
    379, // Registeel
    380, // Latias
    381, // Latios
    485, // Heatran
    486, // Regigigas
    638, // Cobalion
    639, // Terrakion
    640, // Virizion
    894, // Regieleki
    895  // Regidrago
]);

// Sirve para excluir Legendarios/Singulares/Míticos SOLO de la calculadora de
// daño de Champions (Pokedex, Comparador y Tabla de velocidad los siguen
// mostrando, y el modo Random tampoco filtra nada).
function isLegendaryOrMythical(pokemon) {
    const speciesId = getSpeciesIdFromUrl(pokemon.speciesUrl);
    if (speciesId === null) return false;
    if (REGULATION_MD_ALLOWED_SPECIES_IDS.has(speciesId)) return false;
    return LEGENDARY_MYTHICAL_SPECIES_IDS.has(speciesId);
}

// Mega Tatsugiri (cualquiera de sus 3 formas) tiene Special Order: sube +1 de
// Ataque Especial al entrar en combate, así que al elegirla se deja el stage en +1 automático.
// El stage se puede seguir cambiando a mano en el selector.
function isMegaTatsugiri(pokemon) {
    return Boolean(pokemon) && pokemon.isMega
        && /tatsugiri/i.test(`${pokemon.speciesSlug || ''} ${pokemon.name || ''}`);
}

// Ajusta los stages que dependen de entrar en combate. Si se reemplaza a Mega
// Tatsugiri por otro Pokémon, se saca el +1 automático para que no se herede.
function applyEntryStages(slot, previousPokemon, newPokemon) {
    if (isMegaTatsugiri(newPokemon)) {
        slot.stages['special-attack'] = 1;
    } else if (isMegaTatsugiri(previousPokemon) && slot.stages['special-attack'] === 1) {
        slot.stages['special-attack'] = 0;
    }
}
const OHKO_MOVES = ['fissure', 'guillotine', 'horn-drill', 'sheer-cold'];

// Move data fetched lazily from PokeAPI and cached by move name.
const moveDataCache = {};

async function getMoveData(moveName, moveUrl) {
    if (moveDataCache[moveName]) {
        return moveDataCache[moveName];
    }
    try {
        const response = await fetch(moveUrl);
        const data = await response.json();
        const info = {
            name: data.name,
            power: data.power,
            type: data.type.name,
            category: data.damage_class ? data.damage_class.name : 'status',
            accuracy: data.accuracy,
            target: data.target ? data.target.name : 'selected-pokemon',
            drain: data.meta ? data.meta.drain : 0,
            minHits: data.meta ? data.meta.min_hits : null,
            maxHits: data.meta ? data.meta.max_hits : null,
            hasSecondaryEffect: Boolean(
                (data.meta && data.meta.ailment && data.meta.ailment.name !== 'none' && data.meta.ailment_chance > 0)
                || (data.stat_changes && data.stat_changes.length > 0)
            )
        };
        moveDataCache[moveName] = info;
        return info;
    } catch (error) {
        return null;
    }
}

function effectivenessLabel(mult) {
    if (mult === 0) return 'No effect';
    if (mult > 1) return mult >= 4 ? 'Super effective (×4)' : 'Super effective';
    if (mult < 1) return mult <= 0.25 ? 'Not very effective (×0.25)' : 'Not very effective';
    return '';
}

// ===== Movimientos cuyo poder depende del peso =====
// PokeAPI les pone poder null (por eso antes aparecían como "Status move").
//  - Low Kick / Grass Knot: según el peso del RIVAL.
//  - Heavy Slam / Heat Crash: según el peso del atacante dividido el del rival.
const WEIGHT_POWER_MOVES = {
    'low-kick': 'defender',
    'grass-knot': 'defender',
    'heavy-slam': 'ratio',
    'heat-crash': 'ratio'
};

// El peso se guarda como texto ("130.0 kg"); acá se vuelve a número.
// Heavy Metal duplica el peso y Light Metal lo reduce a la mitad.
function getEffectiveWeightKg(pokemon, abilityName) {
    let kg = parseFloat(pokemon.weight);
    if (!Number.isFinite(kg) || kg <= 0) kg = 0.1;
    if (abilityName === 'heavy-metal') kg *= 2;
    if (abilityName === 'light-metal') kg *= 0.5;
    return kg;
}

function getWeightBasedPower(moveName, attackerPokemon, attackerAbility, defenderPokemon, defenderAbility) {
    const kind = WEIGHT_POWER_MOVES[moveName];
    if (!kind) return null;

    const defenderKg = getEffectiveWeightKg(defenderPokemon, defenderAbility);

    if (kind === 'defender') {
        if (defenderKg >= 200) return 120;
        if (defenderKg >= 100) return 100;
        if (defenderKg >= 50) return 80;
        if (defenderKg >= 25) return 60;
        if (defenderKg >= 10) return 40;
        return 20;
    }

    const ratio = getEffectiveWeightKg(attackerPokemon, attackerAbility) / defenderKg;
    if (ratio >= 5) return 120;
    if (ratio >= 4) return 100;
    if (ratio >= 3) return 80;
    if (ratio >= 2) return 60;
    return 40;
}

// currentHP = PS que le quedan al rival (por defecto, vida llena). Todo el
// cálculo de golpes se hace contra esos PS, no contra el máximo.
function koLabelForResult(minPercent, maxPercent, rolls, defenderHP, currentHP = defenderHP) {
    const remaining = Math.max(1, currentHP);
    const minDamage = Math.min(...rolls);
    const maxDamage = Math.max(...rolls);

    if (minDamage >= remaining) return 'Guaranteed OHKO';
    if (maxDamage >= remaining) {
        const chance = rolls.filter((d) => d >= remaining).length;
        return `Possible OHKO (${Math.round((chance / rolls.length) * 100)}%)`;
    }
    const bestHits = Math.ceil(remaining / maxDamage);
    const worstHits = Math.ceil(remaining / minDamage);
    if (bestHits === worstHits) return `Guaranteed ${bestHits}HKO`;
    return `${bestHits}-${worstHits}HKO`;
}

// Computes the damage that damageSlots[attackerIndex]'s move #moveIndex would
// deal to the other damage slot, given the current field state. Returns null
// if either slot is empty or the move hasn't been selected, {pending:true} if
// the move's data hasn't finished loading yet, or a result object otherwise.
function computeMoveDamage(attackerIndex, moveIndex) {
    const attackerSlot = damageSlots[attackerIndex];
    const defenderIndex = attackerIndex === 0 ? 1 : 0;
    const defenderSlot = damageSlots[defenderIndex];

    if (!attackerSlot || !defenderSlot || !attackerSlot.pokemon || !defenderSlot.pokemon) {
        return null;
    }

    const moveSlot = attackerSlot.moves[moveIndex];
    if (!moveSlot || !moveSlot.name) {
        return null;
    }

    const move = moveDataCache[moveSlot.name];
    if (!move) {
        return { pending: true };
    }

    if (move.category === 'status' || move.power === null) {
        if (!FIXED_DAMAGE_MOVES[moveSlot.name] && !OHKO_MOVES.includes(moveSlot.name) && !WEIGHT_POWER_MOVES[moveSlot.name]) {
            return { status: true, move };
        }
    }

    const attackerPokemon = attackerSlot.pokemon;
    const defenderPokemon = defenderSlot.pokemon;
    const isCrit = Boolean(moveSlot.isCrit);
    const attackerSide = damageField.sides[attackerIndex];
    const defenderSide = damageField.sides[defenderIndex];
    const attackerAbility = attackerSlot.abilityName || '';
    const defenderAbility = defenderSlot.abilityName || '';

    // Weather Ball y Terrain Pulse cambian de tipo y duplican su poder (50 -> 100)
    // según el clima / terreno activo. Esto se resuelve ANTES de cualquier otra
    // cosa porque el tipo define inmunidades, STAB y efectividad.
    const WEATHER_BALL_TYPES = { sun: 'fire', rain: 'water', sand: 'rock', snow: 'ice' };
    const TERRAIN_PULSE_TYPES = { electric: 'electric', grassy: 'grass', misty: 'fairy', psychic: 'psychic' };
    let moveType = move.type;
    let power = move.power;
    let typeSetByMove = false;

    // Poder según el peso (Low Kick, Grass Knot, Heavy Slam, Heat Crash).
    const weightPower = getWeightBasedPower(moveSlot.name, attackerPokemon, attackerAbility, defenderPokemon, defenderAbility);
    if (weightPower !== null) {
        power = weightPower;
    }

    if (moveSlot.name === 'weather-ball' && WEATHER_BALL_TYPES[damageField.weather]) {
        moveType = WEATHER_BALL_TYPES[damageField.weather];
        power = move.power * 2;
        typeSetByMove = true;
    } else if (moveSlot.name === 'terrain-pulse' && TERRAIN_PULSE_TYPES[damageField.terrain]) {
        moveType = TERRAIN_PULSE_TYPES[damageField.terrain];
        power = move.power * 2;
        typeSetByMove = true;
    }

    // Estados del atacante y del rival.
    const attackerStatus = attackerSlot.status || '';
    const defenderStatus = defenderSlot.status || '';
    if (moveSlot.name === 'facade' && attackerStatus) power *= 2;
    if (['venoshock', 'barb-barrage'].includes(moveSlot.name) && isPoisonedStatus(defenderStatus)) power *= 2;
    if (['hex', 'infernal-parade'].includes(moveSlot.name) && defenderStatus) power *= 2;
    if (moveSlot.name === 'smelling-salts' && defenderStatus === 'paralysis') power *= 2;

    // Type-changing abilities swap Normal moves to a different type.
    if (moveType === 'normal') {
        if (attackerAbility === 'aerilate') moveType = 'flying';
        else if (attackerAbility === 'pixilate') moveType = 'fairy';
        else if (attackerAbility === 'refrigerate') moveType = 'ice';
        else if (attackerAbility === 'galvanize') moveType = 'electric';
    }

    const defTypeSlugs = defenderPokemon.typeSlugs;
    const typeEff = getTypeEffectiveness(moveType, defTypeSlugs);

    const IMMUNITY_ABILITY_TYPES = {
        levitate: 'ground', 'flash-fire': 'fire', 'volt-absorb': 'electric', 'water-absorb': 'water',
        'storm-drain': 'water', 'lightning-rod': 'electric', 'sap-sipper': 'grass', 'dry-skin': 'water',
        'motor-drive': 'electric'
    };
    let immune = typeEff === 0;
    if (IMMUNITY_ABILITY_TYPES[defenderAbility] === moveType) immune = true;
    if (defenderAbility === 'wonder-guard' && typeEff <= 1) immune = true;

    if (immune) {
        return { immune: true, move, moveType };
    }

    if (defenderSide.protect) {
        return { blocked: true, move, moveType };
    }

    const defenderHP = computeChampionsStat(defenderPokemon, defenderSlot, 'hp');
    const attackerHP = computeChampionsStat(attackerPokemon, attackerSlot, 'hp');

    // OHKO moves: not modeled by the power formula, just flag them.
    if (OHKO_MOVES.includes(moveSlot.name)) {
        return { ohko: true, move, moveType, effTag: effectivenessLabel(typeEff) };
    }

    // Fixed-damage moves bypass stats, STAB, weather, etc.
    if (FIXED_DAMAGE_MOVES[moveSlot.name]) {
        const setting = FIXED_DAMAGE_MOVES[moveSlot.name];
        const fixedDamage = setting === 'level' ? 50 : setting;
        const percent = (fixedDamage / defenderHP) * 100;
        const rolls = [fixedDamage];
        return {
            minPercent: percent,
            maxPercent: percent,
            koLabelText: koLabelForResult(percent, percent, rolls, defenderHP, getCurrentHp(defenderSlot)),
            effTag: effectivenessLabel(typeEff),
            move,
            moveType
        };
    }

    const isSpecial = move.category === 'special';
    const atkStatKey = isSpecial ? 'special-attack' : 'attack';
    const defStatKey = isSpecial ? 'special-defense' : 'defense';

    // Crits ignore the attacker's negative stage and the defender's positive stage.
    let attackerStage = getEffectiveStage(attackerSlot, atkStatKey);
    if (isCrit && attackerStage < 0) attackerStage = 0;
    let defenderStage = getEffectiveStage(defenderSlot, defStatKey);
    if (isCrit && defenderStage > 0) defenderStage = 0;

    let atkStat = Math.floor(computeChampionsStat(attackerPokemon, attackerSlot, atkStatKey) * stageMultiplier(attackerStage));
    let defStat = Math.floor(computeChampionsStat(defenderPokemon, defenderSlot, defStatKey) * stageMultiplier(defenderStage));

    if (!isSpecial && (attackerAbility === 'huge-power' || attackerAbility === 'pure-power')) {
        atkStat *= 2;
    }

    if (!isSpecial && attackerAbility === 'guts' && attackerStatus) atkStat = Math.floor(atkStat * 1.5);
    if (!isSpecial && attackerAbility === 'toxic-boost' && isPoisonedStatus(attackerStatus)) atkStat = Math.floor(atkStat * 1.5);
    if (isSpecial && attackerAbility === 'flare-boost' && attackerStatus === 'burn') atkStat = Math.floor(atkStat * 1.5);
    if (!isSpecial && defenderAbility === 'marvel-scale' && defenderStatus) defStat = Math.floor(defStat * 1.5);

    if (isSpecial && getEffectiveItem(defenderSlot) === 'Assault Vest') defStat = Math.floor(defStat * 1.5);
    if (getEffectiveItem(defenderSlot) === 'Eviolite') defStat = Math.floor(defStat * 1.5);
    if (damageField.weather === 'sand' && isSpecial && defTypeSlugs.includes('rock')) defStat = Math.floor(defStat * 1.5);
    if (damageField.weather === 'snow' && !isSpecial && defTypeSlugs.includes('ice')) defStat = Math.floor(defStat * 1.5);

    const level = 50;
    const rawDamage = Math.floor(Math.floor(Math.floor((2 * level) / 5 + 2) * power * atkStat / defStat) / 50) + 2;

    let mod = 1;

    // Spread-move reduction in Doubles.
    if (damageField.format === 'doubles' && ['all-other-pokemon', 'all-opponents'].includes(move.target)) {
        mod *= 0.75;
    }

    // Weather.
    if (damageField.weather === 'rain') {
        if (moveType === 'water') mod *= 1.5;
        if (moveType === 'fire') mod *= 0.5;
    } else if (damageField.weather === 'sun') {
        if (moveType === 'fire') mod *= 1.5;
        if (moveType === 'water') mod *= 0.5;
    }

    // Terrain (assumes both Pokémon are grounded).
    if (damageField.terrain === 'electric' && moveType === 'electric') mod *= 1.3;
    if (damageField.terrain === 'grassy' && moveType === 'grass') mod *= 1.3;
    if (damageField.terrain === 'grassy' && ['earthquake', 'bulldoze', 'magnitude'].includes(moveSlot.name)) mod *= 0.5;
    if (damageField.terrain === 'misty' && moveType === 'dragon') mod *= 0.5;
    if (damageField.terrain === 'psychic' && moveType === 'psychic') mod *= 1.3;

    if (isCrit) mod *= 1.5;

    // Quemadura: el daño físico del atacante se reduce a la mitad (Guts y
    // Facade se saltan esa reducción).
    if (attackerStatus === 'burn' && !isSpecial && attackerAbility !== 'guts' && moveSlot.name !== 'facade') {
        mod *= 0.5;
    }

    // STAB.
    if (attackerPokemon.typeSlugs.includes(moveType)) {
        mod *= attackerAbility === 'adaptability' ? 2 : 1.5;
    }
    if (['aerilate', 'pixilate', 'refrigerate', 'galvanize'].includes(attackerAbility) && move.type === 'normal' && !typeSetByMove) {
        mod *= 1.2;
    }

    mod *= typeEff;

    // Offense abilities.
    if (attackerAbility === 'technician' && power <= 60) mod *= 1.5;
    if (attackerAbility === 'sheer-force' && move.hasSecondaryEffect) mod *= 1.3;
    if (attackerAbility === 'iron-fist' && PUNCHING_MOVES.includes(moveSlot.name)) mod *= 1.2;
    if (attackerAbility === 'strong-jaw' && BITING_MOVES.includes(moveSlot.name)) mod *= 1.5;
    if (attackerAbility === 'mega-launcher' && PULSE_MOVES.includes(moveSlot.name)) mod *= 1.5;
    if (attackerAbility === 'punk-rock' && SOUND_MOVES.includes(moveSlot.name)) mod *= 1.3;
    if (attackerAbility === 'tinted-lens' && typeEff > 0 && typeEff < 1) mod *= 2;
    if (attackerAbility === 'reckless' && (move.drain < 0 || RECOIL_MOVES[moveSlot.name])) mod *= 1.2;
    if (attackerAbility === 'sand-force' && damageField.weather === 'sand' && ['rock', 'ground', 'steel'].includes(moveType)) mod *= 1.3;
    if (attackerAbility === 'neuroforce' && typeEff > 1) mod *= 1.25;
    if (attackerAbility === 'water-bubble' && moveType === 'water') mod *= 2;
    if (attackerAbility === 'dragons-maw' && moveType === 'dragon') mod *= 1.5;
    if (attackerAbility === 'transistor' && moveType === 'electric') mod *= 1.3;

    // Offense items.
    const attackerItem = getEffectiveItem(attackerSlot);
    if (attackerItem === 'Life Orb') mod *= 1.3;
    if (attackerItem === 'Choice Band' && !isSpecial) mod *= 1.5;
    if (attackerItem === 'Choice Specs' && isSpecial) mod *= 1.5;
    if (attackerItem === 'Muscle Band' && !isSpecial) mod *= 1.1;
    if (attackerItem === 'Wise Glasses' && isSpecial) mod *= 1.1;
    if (attackerItem === 'Expert Belt' && typeEff > 1) mod *= 1.2;
    if (TYPE_BOOST_ITEMS[attackerItem] === moveType) mod *= 1.2;

    // Defense abilities.
    if (['filter', 'solid-rock', 'prism-armor'].includes(defenderAbility) && typeEff > 1) mod *= 0.75;
    if (['multiscale', 'shadow-shield'].includes(defenderAbility)
        && getCurrentHp(defenderSlot) >= getDamageMaxHp(defenderSlot)) mod *= 0.5; // solo con vida llena
    if (defenderAbility === 'thick-fat' && ['fire', 'ice'].includes(moveType)) mod *= 0.5;
    if (defenderAbility === 'heatproof' && moveType === 'fire') mod *= 0.5;
    if (defenderAbility === 'fur-coat' && !isSpecial) mod *= 0.5;
    if (defenderAbility === 'ice-scales' && isSpecial) mod *= 0.5;
    if (defenderAbility === 'punk-rock' && SOUND_MOVES.includes(moveSlot.name)) mod *= 0.5;
    if (attackerAbility === 'water-bubble' && moveType === 'fire') mod *= 0.5;

    // Defender's resist berry (assumed unconsumed / active).
    if (TYPE_RESIST_BERRIES[getEffectiveItem(defenderSlot)] === moveType && typeEff > 1) mod *= 0.5;

    // Screens (bypassed by crits).
    if (!isCrit) {
        const screenReduction = damageField.format === 'doubles' ? 2 / 3 : 0.5;
        if (defenderSide.auroraVeil) {
            mod *= screenReduction;
        } else if (!isSpecial && defenderSide.reflect) {
            mod *= screenReduction;
        } else if (isSpecial && defenderSide.lightScreen) {
            mod *= screenReduction;
        }
    }

    if (attackerSide.helpingHand) mod *= 1.5;
    if (attackerSide.charge && moveType === 'electric') mod *= 2;

    const hitsMultiplier = (move.minHits && move.maxHits && move.minHits !== move.maxHits)
        ? (move.minHits + move.maxHits) / 2
        : 1;

    const rolls = [];
    for (let i = 0; i <= 15; i += 1) {
        const randomFactor = (85 + i) / 100;
        let dmg = Math.floor(rawDamage * mod * randomFactor);
        dmg = Math.max(1, dmg);
        dmg = Math.round(dmg * hitsMultiplier);
        rolls.push(dmg);
    }

    const minDamage = rolls[0];
    const maxDamage = rolls[15];
    const minPercent = (minDamage / defenderHP) * 100;
    const maxPercent = (maxDamage / defenderHP) * 100;

    // Curación (ej. Giga Drain): esto sigue mostrándose junto al % de daño,
    // porque no es daño que reciba el atacante.
    let drainText = null;
    if (move.drain > 0) {
        const fraction = move.drain / 100;
        const minSelf = (minDamage * fraction / attackerHP) * 100;
        const maxSelf = (maxDamage * fraction / attackerHP) * 100;
        drainText = `(${minSelf.toFixed(1)} - ${maxSelf.toFixed(1)}% healed)`;
    }

    // Daño que el propio atacante recibe por atacar: retroceso (ej. Double-Edge,
    // Flare Blitz) y habilidades de contacto del rival (ej. Rough Skin, Iron
    // Barbs). Magic Guard en el atacante anula ambos por ser daño indirecto.
    const selfDamageParts = [];
    if (attackerAbility !== 'magic-guard') {
        const recoilFraction = move.drain < 0
            ? Math.abs(move.drain) / 100
            : (RECOIL_MOVES[moveSlot.name] || 0);
        if (recoilFraction > 0) {
            const minRecoil = (minDamage * recoilFraction / attackerHP) * 100;
            const maxRecoil = (maxDamage * recoilFraction / attackerHP) * 100;
            selfDamageParts.push(`${minRecoil.toFixed(1)}-${maxRecoil.toFixed(1)}% recoil`);
        }

        const contactFraction = CONTACT_DAMAGE_ABILITIES[defenderAbility];
        if (contactFraction && attackerAbility !== 'long-reach' && CONTACT_MOVES.includes(moveSlot.name)) {
            const contactPercent = contactFraction * 100;
            const abilityLabel = capitalizeWords(defenderAbility);
            selfDamageParts.push(`${contactPercent.toFixed(1)}% ${abilityLabel}`);
        }
    }
    const selfDamageText = selfDamageParts.length ? selfDamageParts.join(' + ') : null;

    return {
        minPercent,
        maxPercent,
        koLabelText: koLabelForResult(minPercent, maxPercent, rolls, defenderHP, getCurrentHp(defenderSlot)),
        drainText,
        selfDamageText,
        effTag: effectivenessLabel(typeEff),
        hitsNote: weightPower !== null ? `BP ${weightPower}` : (hitsMultiplier > 1 ? `~${hitsMultiplier} hits` : null),
        move,
        moveType
    };
}

function renderDamageResultsForSlot(index) {
    const container = document.querySelector(`[data-dmg-results="${index}"]`);
    if (!container) return;

    const slot = damageSlots[index];
    const otherIndex = index === 0 ? 1 : 0;
    const otherSlot = damageSlots[otherIndex];

    if (!slot || !slot.pokemon || !otherSlot || !otherSlot.pokemon) {
        container.innerHTML = '';
        return;
    }

    const rows = slot.moves.map((moveSlot, moveIndex) => {
        if (!moveSlot.name) {
            return '';
        }

        if (!moveDataCache[moveSlot.name]) {
            const moveRef = findMoveRef(slot.pokemon, moveSlot.name);
            if (moveRef) {
                getMoveData(moveRef.name, moveRef.url).then(() => renderDamageResultsForSlot(index));
            }
            return `
                <div class="dmg-result-row">
                    <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}</span>
                    <span class="dmg-result-value dmg-result-muted">Loading…</span>
                </div>
            `;
        }

        const result = computeMoveDamage(index, moveIndex);
        if (!result || result.pending) {
            return `
                <div class="dmg-result-row">
                    <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}</span>
                    <span class="dmg-result-value dmg-result-muted">Loading…</span>
                </div>
            `;
        }

        if (result.status) {
            return `
                <div class="dmg-result-row">
                    <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}</span>
                    <span class="dmg-result-value dmg-result-muted">Status move</span>
                </div>
            `;
        }

        if (result.immune) {
            return `
                <div class="dmg-result-row">
                    <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}</span>
                    <span class="dmg-result-value dmg-result-muted">No effect</span>
                </div>
            `;
        }

        if (result.blocked) {
            return `
                <div class="dmg-result-row">
                    <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}</span>
                    <span class="dmg-result-value dmg-result-muted">Blocked (Protect)</span>
                </div>
            `;
        }

        if (result.ohko) {
            return `
                <div class="dmg-result-row">
                    <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}</span>
                    <span class="dmg-result-value dmg-result-muted">OHKO move (accuracy-based, not a %)</span>
                </div>
            `;
        }

        const { minPercent, maxPercent, koLabelText, drainText, selfDamageText, effTag, hitsNote } = result;

        return `
            <div class="dmg-result-row ${moveSlot.isCrit ? 'is-crit' : ''}">
                <span class="dmg-result-move">${capitalizeWords(moveSlot.name)}${moveSlot.isCrit ? ' 💥' : ''}</span>
                <span class="dmg-result-value">
                    ${minPercent.toFixed(1)}% - ${maxPercent.toFixed(1)}%
                    ${effTag ? `<small class="dmg-eff-tag">${effTag}</small>` : ''}
                    ${hitsNote ? `<small class="dmg-hits-note">${hitsNote}</small>` : ''}
                    ${drainText ? `<small class="dmg-drain-note">${drainText}</small>` : ''}
                </span>
                <div class="dmg-result-ko-row">
                    <span class="dmg-result-ko">${koLabelText}</span>
                    ${selfDamageText ? `<span class="dmg-result-self-dmg">${selfDamageText}</span>` : ''}
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = `
        <div class="dmg-results-header">Damage vs ${otherSlot.pokemon.name}${otherSlot.currentHp !== null && otherSlot.currentHp !== undefined ? ` (at ${formatHpPercent((getCurrentHp(otherSlot) / getDamageMaxHp(otherSlot)) * 100)}% HP)` : ''}</div>
        ${rows || '<p class="dmg-results-empty">Select moves to see damage.</p>'}
    `;
}

function refreshDamageResults() {
    renderDamageResultsForSlot(0);
    renderDamageResultsForSlot(1);
    updateDamageStatusInfo(0);
    updateDamageStatusInfo(1);
    updateDamageSeedInfo(0);
    updateDamageSeedInfo(1);
    updateDamageSpeedIndicator();
}

function stageOptionsHtml(current) {
    let html = '';
    for (let stage = -6; stage <= 6; stage += 1) {
        const label = stage > 0 ? `+${stage}` : `${stage}`;
        html += `<option value="${stage}" ${current === stage ? 'selected' : ''}>${label}</option>`;
    }
    return html;
}

function renderDamageSearchResults(index, term) {
    const resultsContainer = document.querySelector(`.damage-search-results[data-dmg-slot="${index}"]`);
    if (!resultsContainer) return;

    const normalized = term.trim().toLowerCase();
    if (normalized === '') {
        resultsContainer.innerHTML = '';
        return;
    }

    // En modo Random no se filtra nada: entran legendarios, míticos, Megas,
    // formas alternativas y pre-evoluciones.
    const isRandomMode = damageMode === 'random';
    const matches = allPokemons
        .filter((p) => isRandomMode || !isLegendaryOrMythical(p))
        .filter((p) => isRandomMode || isFinalEvolution(p))
        .filter((p) => `${p.id} ${p.name}`.toLowerCase().includes(normalized))
        .slice(0, isRandomMode ? 12 : 8);

    resultsContainer.innerHTML = matches.length === 0
        ? '<p class="comparator-no-results">No results</p>'
        : matches.map((p) => `
            <button type="button" class="comparator-result-item damage-result-item" data-dmg-slot="${index}" data-api-id="${p.apiId}">
                <img src="${p.image}" alt="${p.name}" />
                <span>${p.id} ${p.name}</span>
            </button>
        `).join('');
}

// ===== Estados (quemado, paralizado, envenenado...) =====
const DAMAGE_STATUS_OPTIONS = [
    { value: '', label: 'None' },
    { value: 'burn', label: 'Burn' },
    { value: 'paralysis', label: 'Paralysis' },
    { value: 'poison', label: 'Poison' },
    { value: 'toxic', label: 'Toxic' }
];

// Estados que hacen daño cada turno. Viven solo acá (Status): se sacaron de
// los botones del lado del campo (Field) para no tenerlos repetidos. Siguen
// guardándose en damageField.sides[i] con la misma clave.
const DAMAGE_VOLATILE_OPTIONS = [
    { key: 'binding', label: 'Binding / Infestation', hint: 'Infestation, Fire Spin, Whirlpool, Sand Tomb, Wrap...' },
    { key: 'leechSeed', label: 'Leech Seed', hint: 'Drains 1/8 of max HP each turn' },
    { key: 'saltCure', label: 'Salt Cure', hint: '1/8 each turn (1/4 on Water and Steel types)' },
    { key: 'curse', label: 'Curse', hint: 'Ghost-type Curse: 1/4 each turn' }
];

function isPoisonedStatus(status) {
    return status === 'poison' || status === 'toxic';
}

function renderDamageStatusHtml(index, slot) {
    const side = damageField.sides[index];
    return `
        <div class="dmg-status" data-dmg-status="${index}">
            <div class="dmg-status-title">Status</div>
            <div class="dmg-status-buttons">
                ${DAMAGE_STATUS_OPTIONS.map((opt) => `
                    <button type="button" class="dmg-status-btn ${slot.status === opt.value ? 'active' : ''}" data-dmg-slot="${index}" data-status="${opt.value}">${opt.label}</button>
                `).join('')}
            </div>
            <div class="dmg-status-buttons">
                ${DAMAGE_VOLATILE_OPTIONS.map((opt) => `
                    <button type="button" class="dmg-status-btn dmg-volatile-btn ${side[opt.key] ? 'active' : ''}" data-dmg-slot="${index}" data-volatile="${opt.key}" title="${opt.hint}">${opt.label}</button>
                `).join('')}
            </div>
            <div class="dmg-status-info" data-dmg-status-info="${index}"></div>
        </div>
    `;
}

// Daño (o curación) al final de cada turno por estado, trampas y clima.
// Todo en % de los PS máximos del propio Pokémon.
function computeResidualInfo(index) {
    const slot = damageSlots[index];
    if (!slot || !slot.pokemon) return null;

    const max = getDamageMaxHp(slot);
    const current = getCurrentHp(slot);
    const ability = slot.abilityName || '';
    const types = slot.pokemon.typeSlugs || [];
    const side = damageField.sides[index];
    const magicGuard = ability === 'magic-guard';
    const hpOf = (fraction) => Math.max(1, Math.floor(max * fraction));

    const fixed = [];   // { label, fraction }
    let heal = 0;       // fracción que se cura por turno (Poison Heal)
    let toxic = false;

    if (isPoisonedStatus(slot.status) && ability === 'poison-heal') {
        heal = 1 / 8;
    } else if (!magicGuard) {
        if (slot.status === 'burn') {
            fixed.push({ label: 'Burn', fraction: ability === 'heatproof' ? 1 / 32 : 1 / 16 });
        } else if (slot.status === 'poison') {
            fixed.push({ label: 'Poison', fraction: 1 / 8 });
        } else if (slot.status === 'toxic') {
            toxic = true;
        }
    }

    if (!magicGuard) {
        if (side.binding) fixed.push({ label: 'Binding / Infestation', fraction: 1 / 8 });
        if (side.leechSeed && !types.includes('grass')) fixed.push({ label: 'Leech Seed', fraction: 1 / 8 });
        if (side.saltCure) {
            const weak = types.includes('water') || types.includes('steel');
            fixed.push({ label: 'Salt Cure', fraction: weak ? 1 / 4 : 1 / 8 });
        }
        if (side.curse) fixed.push({ label: 'Curse', fraction: 1 / 4 });

        const sandImmune = types.some((t) => ['rock', 'ground', 'steel'].includes(t))
            || ['overcoat', 'sand-force', 'sand-rush', 'sand-veil'].includes(ability);
        if (damageField.weather === 'sand' && !sandImmune) {
            fixed.push({ label: 'Sandstorm', fraction: 1 / 16 });
        }
    }

    const toxicDamage = (turn) => hpOf(Math.min(turn, 15) / 16);
    const fixedDamage = fixed.reduce((sum, f) => sum + hpOf(f.fraction), 0);
    const healAmount = heal ? hpOf(heal) : 0;

    // Cuántos turnos hasta debilitarse, partiendo de los PS actuales.
    let faintTurn = null;
    if (fixedDamage > 0 || toxic) {
        let hp = current;
        for (let turn = 1; turn <= 30; turn += 1) {
            hp -= fixedDamage + (toxic ? toxicDamage(turn) : 0);
            hp = Math.min(max, hp + healAmount);
            if (hp <= 0) { faintTurn = turn; break; }
        }
    }

    return { max, fixed, heal, healAmount, toxic, fixedDamage, toxicDamage, faintTurn, hpOf };
}

function updateDamageStatusInfo(index) {
    const el = document.querySelector(`[data-dmg-status-info="${index}"]`);
    if (!el) return;

    const info = computeResidualInfo(index);
    if (!info) { el.innerHTML = ''; return; }

    const pct = (hp) => formatHpPercent((hp / info.max) * 100);
    const lines = [];

    info.fixed.forEach((f) => {
        const hp = info.hpOf(f.fraction);
        lines.push(`<li><span>${f.label}</span><strong>${pct(hp)}% <small>(${hp} HP) per turn</small></strong></li>`);
    });

    if (info.heal) {
        lines.push(`<li class="heal"><span>Poison Heal</span><strong>+${pct(info.healAmount)}% <small>(${info.healAmount} HP) per turn</small></strong></li>`);
    }

    if (info.toxic) {
        const steps = [1, 2, 3, 4, 5, 6].map((turn) => `${pct(info.toxicDamage(turn))}%`).join(' → ');
        lines.push(`<li class="toxic"><span>Toxic</span><strong>${steps} <small>… (+${pct(info.hpOf(1 / 16))}% more each turn, max 15/16)</small></strong></li>`);
    }

    if (info.fixed.length + (info.toxic ? 1 : 0) > 1 && !info.toxic) {
        lines.push(`<li class="total"><span>Total</span><strong>${pct(info.fixedDamage)}% <small>(${info.fixedDamage} HP) per turn</small></strong></li>`);
    }

    if (info.faintTurn !== null) {
        lines.push(`<li class="faint"><span>From current HP</span><strong>faints after ${info.faintTurn} turn${info.faintTurn === 1 ? '' : 's'}</strong></li>`);
    }

    el.innerHTML = lines.length ? `<ul>${lines.join('')}</ul>` : '';
}

// ===== Velocidad efectiva y quién se mueve primero =====
const SPEED_WEATHER_ABILITIES = {
    'swift-swim': { weather: 'rain', label: 'Swift Swim (Rain)' },
    'chlorophyll': { weather: 'sun', label: 'Chlorophyll (Sun)' },
    'sand-rush': { weather: 'sand', label: 'Sand Rush (Sand)' },
    'slush-rush': { weather: 'snow', label: 'Slush Rush (Snow)' }
};

function computeEffectiveSpeed(index) {
    const slot = damageSlots[index];
    if (!slot || !slot.pokemon) return null;

    const side = damageField.sides[index];
    const ability = slot.abilityName || '';
    const item = getEffectiveItem(slot);
    const baseSpeed = computeBattleStat(slot.pokemon, slot, 'speed');
    const mods = [];
    let multiplier = 1;

    const stage = getEffectiveStage(slot, 'speed');
    if (stage !== 0) mods.push(`Stage ${stage > 0 ? '+' : ''}${stage}`);

    // Unburden: sin objeto (semilla consumida) la Velocidad se duplica (= +2 etapas).
    if (isUnburdenActive(slot)) { multiplier *= 2; mods.push('Unburden ×2 (item lost)'); }

    if (item === 'Choice Scarf') { multiplier *= 1.5; mods.push('Choice Scarf ×1.5'); }
    if (item === 'Iron Ball') { multiplier *= 0.5; mods.push('Iron Ball ×0.5'); }

    const weatherAbility = SPEED_WEATHER_ABILITIES[ability];
    if (weatherAbility && damageField.weather === weatherAbility.weather) {
        multiplier *= 2;
        mods.push(`${weatherAbility.label} ×2`);
    }
    if (ability === 'surge-surfer' && damageField.terrain === 'electric') {
        multiplier *= 2;
        mods.push('Surge Surfer (Electric Terrain) ×2');
    }

    const quickFeet = ability === 'quick-feet' && Boolean(slot.status);
    if (quickFeet) { multiplier *= 1.5; mods.push('Quick Feet ×1.5'); }

    if (side.tailwind) { multiplier *= 2; mods.push('Tailwind ×2'); }

    if (slot.status === 'paralysis' && !quickFeet) { multiplier *= 0.5; mods.push('Paralysis ×0.5'); }

    return { value: Math.floor(baseSpeed * multiplier), baseSpeed, mods };
}

function updateDamageSpeedIndicator() {
    const el = document.getElementById('damageSpeedIndicator');
    if (!el) return;

    const a = computeEffectiveSpeed(0);
    const b = computeEffectiveSpeed(1);

    if (!a || !b) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }

    const nameA = damageSlots[0].pokemon.name;
    const nameB = damageSlots[1].pokemon.name;
    const trickRoom = Boolean(damageField.trickRoom);

    let verdict;
    let firstIndex = null;
    if (a.value === b.value) {
        verdict = 'Speed tie — 50/50 who moves first';
    } else {
        const aFaster = a.value > b.value;
        const firstIsA = trickRoom ? !aFaster : aFaster;
        firstIndex = firstIsA ? 0 : 1;
        verdict = `${firstIsA ? nameA : nameB} moves first${trickRoom ? ' (Trick Room)' : ''}`;
    }

    const sideHtml = (info, name, idx) => `
        <div class="dmg-speed-side ${firstIndex === idx ? 'is-first' : ''}">
            <span class="dmg-speed-name">${name}</span>
            <strong class="dmg-speed-value">${info.value}</strong>
            <small>${info.mods.length ? info.mods.join(' · ') : 'No modifiers'}</small>
        </div>
    `;

    el.classList.remove('hidden');
    el.innerHTML = `
        ${sideHtml(a, nameA, 0)}
        <div class="dmg-speed-verdict">
            <span class="dmg-speed-bolt">⚡</span>
            <span>${verdict}</span>
            ${trickRoom ? '<small>Trick Room is active: the slower Pokémon goes first</small>' : ''}
        </div>
        ${sideHtml(b, nameB, 1)}
    `;
}

// ===== Barra de vida (PS actuales) =====
function getDamageMaxHp(slot) {
    return computeChampionsStat(slot.pokemon, slot, 'hp');
}

function getCurrentHp(slot) {
    const max = getDamageMaxHp(slot);
    if (slot.currentHp === null || slot.currentHp === undefined) return max;
    return Math.max(1, Math.min(max, Math.round(slot.currentHp)));
}

function formatHpPercent(value) {
    return String(Math.round(value * 10) / 10);
}

function hpBarClass(percent) {
    if (percent > 50) return 'hp-high';
    if (percent > 20) return 'hp-mid';
    return 'hp-low';
}

function renderDamageHpHtml(index, slot) {
    const max = getDamageMaxHp(slot);
    const current = getCurrentHp(slot);
    const percent = (current / max) * 100;

    return `
        <div class="dmg-hp" data-dmg-hp="${index}">
            <div class="dmg-hp-header">
                <span class="dmg-hp-title">Current HP</span>
                <span class="dmg-hp-label" data-dmg-hp-label="${index}">${current} / ${max} (${formatHpPercent(percent)}%)</span>
            </div>
            <div class="dmg-hp-bar">
                <div class="dmg-hp-fill ${hpBarClass(percent)}" data-dmg-hp-fill="${index}" style="width: ${percent}%"></div>
            </div>
            <input type="range" class="dmg-hp-range" data-dmg-slot="${index}" min="1" max="${max}" step="1" value="${current}" aria-label="Current HP" />
            <div class="dmg-hp-inputs">
                <label>HP <input type="number" class="dmg-hp-input" data-dmg-slot="${index}" min="1" max="${max}" value="${current}" /></label>
                <label>% <input type="number" class="dmg-hp-percent" data-dmg-slot="${index}" min="1" max="100" step="any" value="${formatHpPercent(percent)}" /></label>
                <button type="button" class="dmg-hp-reset" data-dmg-slot="${index}">Full</button>
            </div>
        </div>
    `;
}

// Actualiza la barra y sus controles sin volver a dibujar todo (así no se
// pierde el foco mientras se escribe). `source` es el control que se está
// usando ('range' | 'hp' | 'pct'): ese no se reescribe.
function updateDamageHpWidget(index, source) {
    const slot = damageSlots[index];
    const root = document.querySelector(`[data-dmg-hp="${index}"]`);
    if (!root || !slot || !slot.pokemon) return;

    const max = getDamageMaxHp(slot);
    const current = getCurrentHp(slot);
    const percent = (current / max) * 100;

    const range = root.querySelector('.dmg-hp-range');
    const hpInput = root.querySelector('.dmg-hp-input');
    const pctInput = root.querySelector('.dmg-hp-percent');
    const fill = root.querySelector('.dmg-hp-fill');
    const label = root.querySelector('.dmg-hp-label');

    range.max = max;
    hpInput.max = max;
    if (source !== 'range') range.value = current;
    if (source !== 'hp') hpInput.value = current;
    if (source !== 'pct') pctInput.value = formatHpPercent(percent);

    fill.style.width = `${percent}%`;
    fill.className = `dmg-hp-fill ${hpBarClass(percent)}`;
    label.textContent = `${current} / ${max} (${formatHpPercent(percent)}%)`;
}

function setDamageCurrentHp(index, hp, source) {
    const slot = damageSlots[index];
    if (!slot || !slot.pokemon || !Number.isFinite(hp)) return;

    const max = getDamageMaxHp(slot);
    const value = Math.max(1, Math.min(max, Math.round(hp)));
    // Si queda en el máximo, vuelve a "vida llena" y sigue al PS máximo.
    slot.currentHp = value >= max ? null : value;

    updateDamageHpWidget(index, source);
    refreshDamageResults();
}

function updateDamageSlotComputedValues(index) {
    const slot = damageSlots[index];
    if (!slot.pokemon) return;

    STAT_KEYS.forEach((key) => {
        const el = document.querySelector(`[data-dmg-computed="${index}-${key}"]`);
        if (el) {
            el.textContent = computeBattleStat(slot.pokemon, slot, key);
        }
    });

    const totalEl = document.querySelector(`[data-dmg-sp-total="${index}"]`);
    if (totalEl) {
        totalEl.textContent = getSpTotal(slot);
    }

    // Si cambian los puntos de HP, cambia el PS máximo: se actualiza la barra.
    updateDamageHpWidget(index);
}

// ===== Curated set picker inside the Damage Calculator =====
// Reutiliza el mismo índice que alimenta Dex → Popular Sets, así que cualquier
// set que se agregue a POPULAR_SET_ENTRIES aparece automáticamente acá también.
function getCuratedSetsFor(pokemon) {
    if (!pokemon) return [];
    return buildPopularSetsIndex()[pokemon.apiId] || [];
}

// Los sets curados no tienen nombre propio, así que armamos una etiqueta con lo
// que realmente los distingue entre sí: el objeto y la naturaleza.
function curatedSetLabel(entry, entryIndex) {
    const slot = entry.slot;
    const item = slot.item || (slot.pokemon && slot.pokemon.isMega ? 'Mega Stone' : 'No item');
    const nature = NATURE_LABELS_EN[slot.natureKey] || capitalize(slot.natureKey);
    return `Set ${entryIndex + 1} — ${item} · ${nature}${entry.verified ? '' : ' (est.)'}`;
}

// Copia el set curado al slot, pero deja intactas dos cosas: los stat stages
// (son situación de combate, no parte del set) y abilitiesInfo (las
// descripciones ya traducidas y cacheadas para ese Pokémon).
function applyCuratedSetToSlot(index, entryIndex) {
    const slot = damageSlots[index];
    const entry = getCuratedSetsFor(slot.pokemon)[entryIndex];
    if (!entry) return;

    const source = entry.slot;
    slot.abilityName = source.abilityName;
    slot.item = source.item;
    slot.natureKey = source.natureKey;
    slot.sp = { ...source.sp };
    slot.moves = source.moves.map((moveSlot) => ({ name: moveSlot.name, isCrit: false }));
    slot.setIndex = entryIndex;

    // Los movimientos del set pueden no estar todavía en moveDataCache; sin su
    // potencia y tipo el cálculo saldría vacío, así que los pedimos y
    // recalculamos cuando lleguen.
    slot.moves.forEach((moveSlot) => {
        if (!moveSlot.name) return;
        const moveRef = findMoveRef(slot.pokemon, moveSlot.name);
        if (moveRef && !moveDataCache[moveRef.name]) {
            getMoveData(moveRef.name, moveRef.url).then(() => refreshDamageResults());
        }
    });
}

// Cualquier edición manual de habilidad/objeto/naturaleza/SP/movimientos hace
// que el slot ya no sea el set curado, así que el selector vuelve a "Custom".
// No se llama para los stat stages: esos no son parte del set.
function markDamageSlotCustom(index) {
    const slot = damageSlots[index];
    if (slot.setIndex === null) return;
    slot.setIndex = null;
    const select = document.querySelector(`.dmg-set[data-dmg-slot="${index}"]`);
    if (select) select.value = '';
}

function renderDamageCalc() {
    const container = document.getElementById('damageSlots');
    if (!container) return;

    if (allPokemons.length === 0) {
        container.innerHTML = '<p class="empty-state">Loading Pokémon...</p>';
        return;
    }

    container.innerHTML = '';
    const fragment = document.createDocumentFragment();

    damageSlots.forEach((slot, index) => {
        const column = document.createElement('div');
        column.className = 'comparator-column damage-column';

        if (!slot.pokemon) {
            column.innerHTML = `
                <div class="comparator-search">
                    <input type="text" class="comparator-search-input damage-search-input" data-dmg-slot="${index}" placeholder="Search Pokémon..." value="${slot.searchTerm}" />
                    <div class="comparator-search-results damage-search-results" data-dmg-slot="${index}"></div>
                </div>
                ${renderDamageTeamPanelHtml(index, { hideWhenEmpty: true })}
            `;
        } else {
            const pokemon = slot.pokemon;
            const defaultAbility = slot.abilityName || (pokemon.abilities[0] && pokemon.abilities[0].name);
            const teamFull = savedTeams[index].length >= MAX_TEAM_SIZE;
            const curatedSets = getCuratedSetsFor(pokemon);
            const otherMovesHtml = buildRandomOtherMovesHtml(pokemon);

            column.innerHTML = `
                <button class="comparator-remove" type="button" data-remove-dmg-slot="${index}" aria-label="Remove">×</button>
                <button class="damage-team-save" type="button" data-save-team="${index}" ${teamFull ? 'disabled' : ''} aria-label="Guardar en equipo" title="${teamFull ? 'Equipo lleno (6/6)' : 'Guardar este Pokémon en el equipo'}">💾</button>
                <div class="dmg-pane dmg-pane-main">
                <button type="button" class="comparator-open-details" data-open-details="${pokemon.apiId}">
                    <img class="comparator-image" src="${pokemon.image}" alt="${pokemon.name}" />
                    <p class="comparator-id">${pokemon.id}</p>
                    <h3 class="comparator-name">${pokemon.name}</h3>
                </button>
                <div class="types">${pokemon.types}</div>

                <label class="comparator-field dmg-set-field">
                    Set
                    ${curatedSets.length === 0
                        ? `<select class="dmg-set" disabled><option>No curated sets yet</option></select>`
                        : `<select data-dmg-slot="${index}" class="dmg-set">
                            <option value="" ${slot.setIndex === null ? 'selected' : ''}>Custom (manual)</option>
                            ${curatedSets.map((entry, entryIndex) => `
                                <option value="${entryIndex}" ${slot.setIndex === entryIndex ? 'selected' : ''}>${curatedSetLabel(entry, entryIndex)}</option>
                            `).join('')}
                        </select>`}
                </label>
                <button type="button" class="dmg-unburden-btn hidden" data-dmg-slot="${index}"></button>

                <label class="comparator-field">
                    Ability
                    <select data-dmg-slot="${index}" class="dmg-ability">
                        ${damageAbilityOptionsHtml(slot, pokemon, defaultAbility)}
                    </select>
                </label>

                <label class="comparator-field">
                    Item
                    ${pokemon.isMega
                        ? `<input type="text" class="dmg-item-locked" value="Mega Stone (equipped)" disabled />`
                        : `<select data-dmg-slot="${index}" class="dmg-item">
                            <option value="">None</option>
                            ${ITEM_LIST.map((item) => `<option value="${item}" ${slot.item === item ? 'selected' : ''}>${item}</option>`).join('')}
                        </select>`}
                </label>

                <label class="comparator-field">
                    Nature
                    <select data-dmg-slot="${index}" class="dmg-nature">
                        ${Object.keys(NATURES).map((key) => `
                            <option value="${key}" ${slot.natureKey === key ? 'selected' : ''}>
                                ${NATURE_LABELS_EN[key]}${NATURES[key].boost ? ` (+${translateStatName(NATURES[key].boost)} / -${translateStatName(NATURES[key].hinder)})` : ' (Neutral)'}
                            </option>
                        `).join('')}
                    </select>
                </label>

                <div class="comparator-sp-budget">
                    Points used: <strong data-dmg-sp-total="${index}">${getSpTotal(slot)}</strong> / ${MAX_SP_TOTAL}
                </div>

                <div class="dmg-stats">
                    <div class="dmg-stats-header">
                        <span></span><span>SP</span><span>Stage</span><span>Stat</span>
                    </div>
                    ${STAT_KEYS.map((key) => `
                        <div class="dmg-stat-row">
                            <span>${translateStatName(key)}</span>
                            <input type="number" min="0" max="${MAX_SP_PER_STAT}" data-dmg-slot="${index}" data-stat="${key}" class="comparator-sp-input dmg-sp-input" value="${slot.sp[key]}" />
                            ${key === 'hp'
                                ? '<span class="dmg-stage-none">—</span>'
                                : `<select data-dmg-slot="${index}" data-stat="${key}" class="dmg-stage-select">${stageOptionsHtml(getEffectiveStage(slot, key))}</select>`}
                            <strong data-dmg-computed="${index}-${key}">${computeBattleStat(pokemon, slot, key)}</strong>
                        </div>
                    `).join('')}
                </div>
                <div class="dmg-seed-note" data-dmg-seed-note="${index}"></div>

                </div>

                <div class="dmg-pane dmg-pane-side">
                ${renderDamageHpHtml(index, slot)}
                ${renderDamageStatusHtml(index, slot)}
                <div class="dmg-moves">
                    <div class="dmg-moves-header">Moves</div>
                    ${slot.moves.map((moveSlot, moveIndex) => `
                        <div class="dmg-move-row">
                            <select data-dmg-slot="${index}" data-move-index="${moveIndex}" class="dmg-move-select">
                                <option value="">— Select move —</option>
                                ${damageMoveOptionsHtml(pokemon, moveSlot.name, otherMovesHtml)}
                            </select>
                            <label class="comparator-checkbox dmg-crit-checkbox">
                                <input type="checkbox" data-dmg-slot="${index}" data-move-index="${moveIndex}" class="dmg-crit-input" ${moveSlot.isCrit ? 'checked' : ''} />
                                Crit
                            </label>
                        </div>
                    `).join('')}
                </div>

                <div class="dmg-results" data-dmg-results="${index}"></div>

                ${renderDamageTeamPanelHtml(index)}
                </div>
            `;
        }

        fragment.appendChild(column);
    });

    container.appendChild(fragment);
    refreshDamageResults();
}

document.getElementById('damageSlots').addEventListener('input', (event) => {
    const searchInput = event.target.closest('.damage-search-input');
    if (searchInput) {
        const index = Number(searchInput.dataset.dmgSlot);
        damageSlots[index].searchTerm = searchInput.value;
        renderDamageSearchResults(index, searchInput.value);
        return;
    }

    const spInput = event.target.closest('.dmg-sp-input');
    if (spInput) {
        const index = Number(spInput.dataset.dmgSlot);
        const statKey = spInput.dataset.stat;
        const slot = damageSlots[index];

        let value = Math.max(0, Math.min(MAX_SP_PER_STAT, Number(spInput.value) || 0));
        const otherTotal = getSpTotal(slot) - slot.sp[statKey];
        if (otherTotal + value > MAX_SP_TOTAL) {
            value = MAX_SP_TOTAL - otherTotal;
        }
        slot.sp[statKey] = value;
        spInput.value = value;
        markDamageSlotCustom(index);

        updateDamageSlotComputedValues(index);
        refreshDamageResults();
    }
});


// ----- Barra de vida: slider, PS, % y botón "Full" -----
document.getElementById('damageSlots').addEventListener('input', (event) => {
    const range = event.target.closest('.dmg-hp-range');
    if (range) {
        setDamageCurrentHp(Number(range.dataset.dmgSlot), Number(range.value), 'range');
        return;
    }

    const hpInput = event.target.closest('.dmg-hp-input');
    if (hpInput) {
        if (hpInput.value === '') return;
        setDamageCurrentHp(Number(hpInput.dataset.dmgSlot), Number(hpInput.value), 'hp');
        return;
    }

    const pctInput = event.target.closest('.dmg-hp-percent');
    if (pctInput) {
        if (pctInput.value === '') return;
        const index = Number(pctInput.dataset.dmgSlot);
        const slot = damageSlots[index];
        if (!slot || !slot.pokemon) return;
        setDamageCurrentHp(index, (getDamageMaxHp(slot) * Number(pctInput.value)) / 100, 'pct');
    }
});

// Al terminar de escribir, los campos se normalizan (por ejemplo 250% -> 100%).
document.getElementById('damageSlots').addEventListener('change', (event) => {
    const field = event.target.closest('.dmg-hp-input, .dmg-hp-percent');
    if (field) {
        updateDamageHpWidget(Number(field.dataset.dmgSlot));
    }
});

document.getElementById('damageSlots').addEventListener('click', (event) => {
    const statusBtn = event.target.closest('.dmg-status-btn[data-status]');
    if (statusBtn) {
        const index = Number(statusBtn.dataset.dmgSlot);
        damageSlots[index].status = statusBtn.dataset.status;
        const root = statusBtn.closest('.dmg-status');
        root.querySelectorAll('.dmg-status-btn[data-status]').forEach((btn) => {
            btn.classList.toggle('active', btn === statusBtn);
        });
        refreshDamageResults();
        return;
    }

    const volatileBtn = event.target.closest('.dmg-volatile-btn');
    if (volatileBtn) {
        const index = Number(volatileBtn.dataset.dmgSlot);
        const key = volatileBtn.dataset.volatile;
        const side = damageField.sides[index];
        side[key] = !side[key];
        volatileBtn.classList.toggle('active', side[key]);
        renderDamageFieldPanel();
        refreshDamageResults();
        return;
    }

    const resetBtn = event.target.closest('.dmg-hp-reset');
    if (resetBtn) {
        const index = Number(resetBtn.dataset.dmgSlot);
        damageSlots[index].currentHp = null;
        updateDamageHpWidget(index);
        refreshDamageResults();
    }
});

document.getElementById('damageSlots').addEventListener('change', (event) => {
    const setSelect = event.target.closest('.dmg-set');
    if (setSelect) {
        const index = Number(setSelect.dataset.dmgSlot);
        if (setSelect.value === '') {
            // "Custom": no se toca nada, el usuario sigue con lo que tenía.
            damageSlots[index].setIndex = null;
        } else {
            applyCuratedSetToSlot(index, Number(setSelect.value));
            syncAbilityFieldEffects();
            renderDamageCalc();
        }
        return;
    }

    const natureSelect = event.target.closest('.dmg-nature');
    if (natureSelect) {
        const index = Number(natureSelect.dataset.dmgSlot);
        damageSlots[index].natureKey = natureSelect.value;
        markDamageSlotCustom(index);
        updateDamageSlotComputedValues(index);
        refreshDamageResults();
        return;
    }

    const stageSelect = event.target.closest('.dmg-stage-select');
    if (stageSelect) {
        const index = Number(stageSelect.dataset.dmgSlot);
        const statKey = stageSelect.dataset.stat;
        // El selector muestra la etapa real (incluye el +1 de la semilla), así
        // que guardamos solo la parte manual: lo elegido menos el bono.
        damageSlots[index].stages[statKey] = Math.max(-6, Math.min(6, Number(stageSelect.value) - (getSeedActivation(damageSlots[index]) && getSeedActivation(damageSlots[index]).stat === statKey ? 1 : 0)));
        updateDamageSlotComputedValues(index);
        refreshDamageResults();
        return;
    }

    const abilitySelect = event.target.closest('.dmg-ability');
    if (abilitySelect) {
        const index = Number(abilitySelect.dataset.dmgSlot);
        damageSlots[index].abilityName = abilitySelect.value;
        markDamageSlotCustom(index);
        syncAbilityFieldEffects();
        refreshDamageResults();
        return;
    }

    const itemSelect = event.target.closest('.dmg-item');
    if (itemSelect) {
        const index = Number(itemSelect.dataset.dmgSlot);
        damageSlots[index].item = itemSelect.value;
        damageSlots[index].itemLost = false;
        markDamageSlotCustom(index);
        refreshDamageResults();
        return;
    }

    const moveSelect = event.target.closest('.dmg-move-select');
    if (moveSelect) {
        const index = Number(moveSelect.dataset.dmgSlot);
        const moveIndex = Number(moveSelect.dataset.moveIndex);
        damageSlots[index].moves[moveIndex].name = moveSelect.value;
        markDamageSlotCustom(index);
        const slot = damageSlots[index];
        const moveRef = slot.pokemon && findMoveRef(slot.pokemon, moveSelect.value);
        if (moveRef && !moveDataCache[moveRef.name]) {
            getMoveData(moveRef.name, moveRef.url).then(() => refreshDamageResults());
        }
        refreshDamageResults();
        return;
    }

    const critInput = event.target.closest('.dmg-crit-input');
    if (critInput) {
        const index = Number(critInput.dataset.dmgSlot);
        const moveIndex = Number(critInput.dataset.moveIndex);
        damageSlots[index].moves[moveIndex].isCrit = critInput.checked;
        refreshDamageResults();
    }
});

document.getElementById('damageSlots').addEventListener('click', (event) => {
    const openDetailsBtn = event.target.closest('[data-open-details]');
    if (openDetailsBtn) {
        const apiId = Number(openDetailsBtn.dataset.openDetails);
        const pokemon = allPokemons.find((p) => p.apiId === apiId);
        if (pokemon) {
            openPokemonModal(pokemon);
        }
        return;
    }

    const resultItem = event.target.closest('.damage-result-item');
    if (resultItem) {
        const index = Number(resultItem.dataset.dmgSlot);
        const apiId = Number(resultItem.dataset.apiId);
        const pokemon = allPokemons.find((p) => p.apiId === apiId);
        if (pokemon) {
            applyEntryStages(damageSlots[index], damageSlots[index].pokemon, pokemon);
            damageSlots[index].pokemon = pokemon;
            damageSlots[index].currentHp = null;
            damageSlots[index].status = '';
            DAMAGE_VOLATILE_OPTIONS.forEach((opt) => { damageField.sides[index][opt.key] = false; });
            damageSlots[index].searchTerm = '';
            damageSlots[index].setIndex = null;
            damageSlots[index].abilityName = pokemon.abilities[0] && pokemon.abilities[0].name;
            loadDamageAbilities(index, pokemon);
            syncAbilityFieldEffects();
        }
        renderDamageCalc();
        return;
    }

    const removeBtn = event.target.closest('[data-remove-dmg-slot]');
    if (removeBtn) {
        const index = Number(removeBtn.dataset.removeDmgSlot);
        damageSlots[index] = emptyDamageSlot();
        syncAbilityFieldEffects();
        renderDamageCalc();
        return;
    }

    const saveTeamBtn = event.target.closest('[data-save-team]');
    if (saveTeamBtn) {
        const index = Number(saveTeamBtn.dataset.saveTeam);
        saveSlotToTeam(index);
        return;
    }

    const clearTeamBtn = event.target.closest('[data-clear-team]');
    if (clearTeamBtn) {
        const index = Number(clearTeamBtn.dataset.clearTeam);
        clearTeam(index);
        return;
    }

    const exportTeamBtn = event.target.closest('[data-export-team]');
    if (exportTeamBtn) {
        const index = Number(exportTeamBtn.dataset.exportTeam);
        const status = document.querySelector(`[data-export-status="${index}"]`);
        const text = exportTeamToText(index);

        copyTextToClipboard(text).then((success) => {
            if (!status) return;
            status.textContent = success ? '¡Copiado al portapapeles! ✅' : 'No se pudo copiar, probá de nuevo.';
            clearTimeout(Number(status.dataset.hideTimeoutId));
            const timeoutId = setTimeout(() => { status.textContent = ''; }, 2500);
            status.dataset.hideTimeoutId = String(timeoutId);
        });
        return;
    }

    // Check delete before load: the delete button sits nested inside the
    // clickable thumbnail wrapper, so it must win when clicked directly.
    const deleteTeamBtn = event.target.closest('[data-team-delete]');
    if (deleteTeamBtn) {
        const index = Number(deleteTeamBtn.dataset.dmgSlot);
        const entryId = Number(deleteTeamBtn.dataset.teamDelete);
        deleteTeamEntry(index, entryId);
        return;
    }

    const unburdenBtn = event.target.closest('.dmg-unburden-btn');
    if (unburdenBtn) {
        const index = Number(unburdenBtn.dataset.dmgSlot);
        damageSlots[index].itemLost = !damageSlots[index].itemLost;
        refreshDamageResults();
        return;
    }

    const loadTeamBtn = event.target.closest('[data-team-load]');
    if (loadTeamBtn) {
        const index = Number(loadTeamBtn.dataset.dmgSlot);
        const entryId = Number(loadTeamBtn.dataset.teamLoad);
        loadTeamEntryIntoSlot(index, entryId);
    }
});

document.getElementById('damageFieldPanel').addEventListener('click', () => {
    // Field conditions (weather/terrain/screens/spikes/etc.) affect both slots'
    // damage output — refresh after the existing handler above updates state.
    refreshDamageResults();
});

// ===== Dex tab: Moves / Items / Abilities browser =====
// Each section shares the same shape: a searchable index list on the left and a
// detail panel on the right. The index lists (names + urls only) are fetched once
// on first open; full detail is fetched per entry and cached.

// Only these item categories are held/battle items — everything else (medicine,
// Poké Balls, TMs, key items, evolution stones, mail, curry stuff, etc.) is
// filtered out. Z-Crystals and Dynamax Crystals are left out on purpose: Pokémon
// Champions only uses Mega Evolution as its battle gimmick.
const COMPETITIVE_ITEM_CATEGORIES = [
    'held-items', 'choice', 'bad-held-items', 'plates', 'species-specific',
    'type-enhancement', 'type-protection', 'in-a-pinch', 'picky-healing',
    'jewels', 'mega-stones', 'memories'
];

const DEX_SECTIONS = {
    moves: {
        indexUrl: 'https://pokeapi.co/api/v2/move?limit=1000',
        emptyHint: 'Search a move to see its power, accuracy, type, full effect and every Pokémon that can learn it.'
    },
    items: {
        categories: COMPETITIVE_ITEM_CATEGORIES,
        emptyHint: 'Search a held/battle item to see exactly what it does and its damage modifiers.'
    },
    abilities: {
        indexUrl: 'https://pokeapi.co/api/v2/ability?limit=400',
        emptyHint: 'Search an ability to see its effect and every Pokémon that has it.'
    }
};

const dexState = {
    moves: { index: [], loaded: false, loading: false, selected: null, term: '' },
    items: { index: [], loaded: false, loading: false, selected: null, term: '' },
    abilities: { index: [], loaded: false, loading: false, selected: null, term: '' }
};

const dexDetailCache = { moves: {}, items: {}, abilities: {} };

let dexInitialized = false;

function dexListEl(section) {
    return document.querySelector(`[data-dex-list="${section}"]`);
}

function dexDetailEl(section) {
    return document.querySelector(`[data-dex-detail="${section}"]`);
}

async function loadDexIndex(section) {
    const state = dexState[section];
    if (state.loaded || state.loading) return;

    state.loading = true;
    const listEl = dexListEl(section);
    if (listEl) listEl.innerHTML = '<p class="dex-status">Loading...</p>';

    try {
        if (DEX_SECTIONS[section].categories) {
            // Items: fetch each competitive category and merge, deduping by name
            // in case an item somehow shows up under more than one category.
            const results = await Promise.allSettled(
                DEX_SECTIONS[section].categories.map((slug) =>
                    fetch(`https://pokeapi.co/api/v2/item-category/${slug}`).then((res) => res.json())
                )
            );

            const seen = new Set();
            const merged = [];
            results.forEach((result) => {
                if (result.status !== 'fulfilled') return;
                (result.value.items || []).forEach((item) => {
                    if (seen.has(item.name)) return;
                    seen.add(item.name);
                    merged.push({ name: item.name, url: item.url, label: capitalizeWords(item.name) });
                });
            });
            merged.sort((a, b) => a.label.localeCompare(b.label));
            state.index = merged;
        } else {
            const response = await fetch(DEX_SECTIONS[section].indexUrl);
            const data = await response.json();
            state.index = data.results.map((entry) => ({
                name: entry.name,
                url: entry.url,
                label: capitalizeWords(entry.name)
            }));
        }
        state.loaded = true;
    } catch (error) {
        if (listEl) listEl.innerHTML = '<p class="dex-status">Could not load the list.</p>';
    } finally {
        state.loading = false;
    }

    renderDexList(section);
}

function renderDexList(section) {
    const listEl = dexListEl(section);
    const state = dexState[section];
    if (!listEl || !state.loaded) return;

    const term = state.term.trim().toLowerCase();
    const matches = (term === ''
        ? state.index
        : state.index.filter((entry) => entry.name.includes(term) || entry.label.toLowerCase().includes(term))
    ).slice(0, 60);

    if (matches.length === 0) {
        listEl.innerHTML = '<p class="dex-status">No results.</p>';
        return;
    }

    listEl.innerHTML = matches.map((entry) => `
        <button type="button" class="dex-list-item ${state.selected === entry.name ? 'active' : ''}"
            data-dex-pick="${section}" data-dex-name="${entry.name}">
            ${entry.label}
        </button>
    `).join('');
}

// --- Detail fetchers, one per section ---

async function fetchMoveDetail(entry) {
    const response = await fetch(entry.url);
    const data = await response.json();
    const effectEntry = data.effect_entries.find((e) => e.language.name === 'en');
    const flavorEntry = [...data.flavor_text_entries].reverse().find((e) => e.language.name === 'en');

    let effect = effectEntry ? effectEntry.effect : null;
    if (effect && data.effect_chance) {
        effect = effect.replace(/\$effect_chance/g, data.effect_chance);
    }

    return {
        label: capitalizeWords(data.name),
        type: data.type.name,
        facts: [
            ['Type', translateType(data.type.name)],
            ['Category', capitalizeWords(data.damage_class ? data.damage_class.name : 'status')],
            ['Power', data.power === null ? '—' : data.power],
            ['Accuracy', data.accuracy === null ? '—' : `${data.accuracy}%`],
            ['PP', data.pp === null ? '—' : data.pp],
            ['Priority', data.priority],
            ['Target', capitalizeWords(data.target ? data.target.name : 'selected-pokemon')],
            ['Crit rate', data.meta && data.meta.crit_rate ? `+${data.meta.crit_rate}` : 'Normal'],
            ['Effect chance', data.effect_chance ? `${data.effect_chance}%` : '—'],
            ['Drain / Recoil', data.meta && data.meta.drain ? `${data.meta.drain}%` : '—'],
            ['Hits', data.meta && data.meta.min_hits ? `${data.meta.min_hits}-${data.meta.max_hits}` : '1'],
            ['Ailment', data.meta && data.meta.ailment && data.meta.ailment.name !== 'none'
                ? `${capitalizeWords(data.meta.ailment.name)} (${data.meta.ailment_chance || 100}%)` : '—']
        ],
        statChanges: (data.stat_changes || []).map((sc) => ({
            stat: translateStatName(sc.stat.name),
            change: sc.change
        })),
        effect,
        flavor: flavorEntry ? flavorEntry.flavor_text.replace(/[\n\f]/g, ' ') : null
    };
}

async function fetchItemDetail(entry) {
    const response = await fetch(entry.url);
    const data = await response.json();
    const effectEntry = data.effect_entries.find((e) => e.language.name === 'en');
    const flavorEntry = [...data.flavor_text_entries].reverse().find((e) => e.language.name === 'en');

    return {
        label: capitalizeWords(data.name),
        sprite: data.sprites ? data.sprites.default : null,
        facts: [
            ['Category', capitalizeWords(data.category ? data.category.name : '—')],
            ['Cost', data.cost ? `${data.cost}` : '—'],
            ['Fling power', data.fling_power === null ? '—' : data.fling_power],
            ['Attributes', (data.attributes || []).map((a) => capitalizeWords(a.name)).join(', ') || '—']
        ],
        effect: effectEntry ? effectEntry.effect : null,
        flavor: flavorEntry
            ? (flavorEntry.text || flavorEntry.flavor_text || '').replace(/[\n\f]/g, ' ')
            : null
    };
}

async function fetchAbilityDetail(entry) {
    const response = await fetch(entry.url);
    const data = await response.json();
    const effectEntry = data.effect_entries.find((e) => e.language.name === 'en');
    const flavorEntry = [...data.flavor_text_entries].reverse().find((e) => e.language.name === 'en');

    // The API hands us every Pokémon with this ability, which is exactly the
    // "who has it" list. Hidden-ability holders are flagged separately.
    const holders = (data.pokemon || []).map((p) => ({
        slug: p.pokemon.name,
        label: capitalizeWords(p.pokemon.name),
        isHidden: p.is_hidden
    }));

    return {
        label: capitalizeWords(data.name),
        facts: [
            ['Generation', capitalizeWords(data.generation ? data.generation.name : '—')],
            ['Pokémon with it', holders.length]
        ],
        effect: effectEntry ? effectEntry.effect : null,
        flavor: flavorEntry ? flavorEntry.flavor_text.replace(/[\n\f]/g, ' ') : null,
        holders
    };
}

const DEX_DETAIL_FETCHERS = {
    moves: fetchMoveDetail,
    items: fetchItemDetail,
    abilities: fetchAbilityDetail
};

async function selectDexEntry(section, name) {
    const state = dexState[section];
    state.selected = name;
    renderDexList(section);

    const detailEl = dexDetailEl(section);
    if (!detailEl) return;

    if (dexDetailCache[section][name]) {
        renderDexDetail(section, dexDetailCache[section][name]);
        return;
    }

    detailEl.innerHTML = '<p class="dex-status">Loading...</p>';

    const entry = state.index.find((item) => item.name === name);
    if (!entry) return;

    try {
        const detail = await DEX_DETAIL_FETCHERS[section](entry);
        dexDetailCache[section][name] = detail;
        if (state.selected === name) {
            renderDexDetail(section, detail);
        }
    } catch (error) {
        detailEl.innerHTML = '<p class="dex-status">Could not load the details.</p>';
    }
}

function dexFactsHtml(facts) {
    return `
        <div class="dex-facts">
            ${facts.map(([label, value]) => `
                <div class="dex-fact">
                    <span>${label}</span>
                    <strong>${value}</strong>
                </div>
            `).join('')}
        </div>
    `;
}

// Filtro "solo evoluciones finales" para las listas de Pokémon del Dex
// (Moves -> quién aprende el movimiento, Abilities -> quién tiene la habilidad).
// Por defecto está apagado (se muestran todos) y se recuerda al cambiar de
// movimiento/habilidad.
let dexFinalOnly = false;

function dexFinalToggleHtml() {
    return `<button type="button" class="dex-final-toggle ${dexFinalOnly ? 'active' : ''}" data-dex-final-toggle aria-pressed="${dexFinalOnly}">Final evolutions only</button>`;
}

// Aplica a un bloque el filtro de texto (si tiene) y el de evolución final,
// y actualiza el contador.
function applyDexHolderFilters(block) {
    if (!block) return;
    const textInput = block.querySelector('[data-dex-learners-filter]');
    const term = textInput ? textInput.value.trim().toLowerCase() : '';
    let visible = 0;

    block.querySelectorAll('[data-holder-chip]').forEach((chip) => {
        const nameMatch = term === '' || (chip.dataset.learnerName || '').includes(term);
        let finalMatch = true;
        if (dexFinalOnly) {
            const apiId = Number(chip.dataset.dexOpenPokemon);
            const pokemon = Number.isNaN(apiId) ? null : allPokemons.find((p) => p.apiId === apiId);
            // Formas que no están en nuestra Pokédex no se pueden verificar: se ocultan.
            finalMatch = pokemon ? isFinalEvolution(pokemon) : false;
        }
        const show = nameMatch && finalMatch;
        chip.classList.toggle('hidden', !show);
        if (show) visible += 1;
    });

    const counter = block.querySelector('[data-dex-learners-count]');
    if (counter) counter.textContent = visible;
}

function refreshDexFinalFilters() {
    document.querySelectorAll('#dexView [data-dex-final-toggle]').forEach((btn) => {
        btn.classList.toggle('active', dexFinalOnly);
        btn.setAttribute('aria-pressed', String(dexFinalOnly));
        applyDexHolderFilters(btn.closest('.dex-block'));
    });
}

function renderDexDetail(section, detail) {
    const detailEl = dexDetailEl(section);
    if (!detailEl) return;

    let extraHtml = '';

    if (section === 'moves' && detail.statChanges && detail.statChanges.length > 0) {
        extraHtml += `
            <div class="dex-block">
                <h4>Stat changes</h4>
                <div class="dex-chip-row">
                    ${detail.statChanges.map((sc) => `
                        <span class="dex-chip ${sc.change > 0 ? 'positive' : 'negative'}">
                            ${sc.change > 0 ? '+' : ''}${sc.change} ${sc.stat}
                        </span>
                    `).join('')}
                </div>
            </div>
        `;
    }

    if (section === 'abilities' && detail.holders) {
        // Match against the Pokédex we already loaded so we can show sprites, and
        // fall back to a plain name chip for forms that aren't in our list.
        const holderChips = detail.holders.map((holder) => {
            const match = allPokemons.find((p) => p.slug === holder.slug);
            const image = match ? match.image : null;
            const label = match ? match.name : holder.label;
            return `
                <button type="button" data-holder-chip class="dex-holder ${holder.isHidden ? 'hidden-ability' : ''}"
                    ${match ? `data-dex-open-pokemon="${match.apiId}"` : 'disabled'}>
                    ${image ? `<img src="${image}" alt="${label}" loading="lazy" />` : ''}
                    <span>${label}${holder.isHidden ? ' (HA)' : ''}</span>
                </button>
            `;
        }).join('');

        extraHtml += `
            <div class="dex-block">
                <h4>Pokémon with this ability (<span data-dex-learners-count>${detail.holders.length}</span>)</h4>
                ${dexFinalToggleHtml()}
                <div class="dex-holders">${holderChips}</div>
            </div>
        `;
    }

    if (section === 'moves') {
        // Todos los Pokémon de la Pokédex que aprenden este movimiento. Las
        // Megas se dejan afuera porque comparten el set de su forma base.
        const moveName = dexState.moves.selected;
        const learners = allPokemons.filter((p) => !p.isMega && p.moves.some((m) => m.name === moveName));

        if (learners.length > 0) {
            extraHtml += `
                <div class="dex-block">
                    <h4>Pokémon that can learn this move (<span data-dex-learners-count>${learners.length}</span>)</h4>
                    <input type="text" class="dex-learners-filter" placeholder="Filter these Pokémon..." data-dex-learners-filter />
                    ${dexFinalToggleHtml()}
                    <div class="dex-holders" data-dex-learners>
                        ${learners.map((p) => `
                            <button type="button" class="dex-holder" data-holder-chip data-dex-open-pokemon="${p.apiId}" data-learner-name="${p.name.toLowerCase()}">
                                <img src="${p.image}" alt="${p.name}" loading="lazy" />
                                <span>${p.name}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        } else {
            extraHtml += `
                <div class="dex-block">
                    <h4>Pokémon that can learn this move</h4>
                    <p class="dex-status">No Pokémon in the Pokédex learns this move.</p>
                </div>
            `;
        }
    }

    detailEl.innerHTML = `
        <div class="dex-detail-header">
            ${detail.sprite ? `<img class="dex-detail-sprite" src="${detail.sprite}" alt="${detail.label}" />` : ''}
            <h3>${detail.label}</h3>
        </div>
        ${dexFactsHtml(detail.facts)}
        ${detail.effect ? `<div class="dex-block"><h4>Effect</h4><p>${detail.effect}</p></div>` : ''}
        ${detail.flavor ? `<div class="dex-block"><h4>In-game description</h4><p class="dex-flavor">${detail.flavor}</p></div>` : ''}
        ${extraHtml}
    `;

    if (dexFinalOnly) {
        refreshDexFinalFilters();
        // Si las cadenas evolutivas todavía no cargaron, isFinalEvolution deja
        // pasar a todos: volvemos a filtrar cuando terminen de cargar.
        if (!evolutionDataLoaded) ensureEvolutionDataLoaded().then(refreshDexFinalFilters);
    }
}

function renderDexEmptyState(section) {
    const detailEl = dexDetailEl(section);
    if (detailEl && !dexState[section].selected) {
        detailEl.innerHTML = `<p class="dex-status">${DEX_SECTIONS[section].emptyHint}</p>`;
    }
}

// ===== Popular Sets: curated Regulation M-C sets =====
// Each entry is plain Showdown-format text, parsed with the same pipeline the
// Damage Calc import box uses (parseOneSetBlock + buildSlotFromParsedSet), so
// there's a single source of truth for "how do we turn text into a slot".
//
// `verified: true` sets come from an exact published spread (a real team paste
// or a stats site that reports the specific EVs). `verified: false` means the
// item/ability/moves are confirmed by usage stats but the exact SP split is a
// reasonable estimate for the role, not a reported number — flagged in the UI.
const POPULAR_SET_ENTRIES = [
    {
        verified: false,
        text: `Rillaboom @ Miracle Seed
Ability: Grassy Surge
EVs: 4 HP / 28 Atk / 32 Spe
Adamant Nature
- Fake Out
- Grassy Glide
- Wood Hammer
- U-turn`
    },
    {
        verified: true,
        text: `Sneasler @ White Herb
Ability: Unburden
EVs: 20 HP / 31 Def / 15 Spe
Jolly Nature
- Fake Out
- Dire Claw
- Close Combat
- Rock Tomb`
    },
    {
        verified: false,
        text: `Incineroar @ Sitrus Berry
Ability: Intimidate
EVs: 20 HP / 22 Def / 24 SpD
Careful Nature
- Fake Out
- Parting Shot
- Flare Blitz
- Throat Chop`
    },
    {
        verified: true,
        text: `Salamence @ Salamencite
Ability: Intimidate
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Hyper Voice
- Flamethrower
- Draco Meteor
- Protect`
    },
    {
        verified: true,
        text: `Kingambit @ Chople Berry
Ability: Defiant
EVs: 31 HP / 25 Atk / 2 Def / 8 Spe
Adamant Nature
- Kowtow Cleave
- Low Kick
- Iron Head
- Sucker Punch`
    },
    {
        verified: true,
        text: `Basculegion @ Life Orb
Ability: Adaptability
EVs: 4 HP / 31 Atk / 11 Def / 20 Spe
Adamant Nature
- Wave Crash
- Last Respects
- Aqua Jet
- Protect`
    },
    {
        verified: false,
        text: `Basculegion @ Mystic Water
Ability: Adaptability
EVs: 16 HP / 32 Atk / 2 Def / 16 Spe
Adamant Nature
- Wave Crash
- Aqua Jet
- Last Respects
- Protect`
    },
    {
        verified: false,
        text: `Basculegion @ Life Orb
Ability: Adaptability
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Last Respects
- Aqua Jet
- Protect
- Wave Crash`
    },
    {
        verified: true,
        text: `Floette-Eternal @ Floettite
Ability: Fairy Aura
EVs: 20 HP / 21 Def / 5 SpA / 20 Spe
Modest Nature
- Moonblast
- Dazzling Gleam
- Light of Ruin
- Protect`
    },
    {
        verified: true,
        text: `Floette-Mega @ Floettite
Ability: Fairy Aura
EVs: 28 HP / 1 Def / 5 SpA / 32 Spe
Modest Nature
- Moonblast
- Dazzling Gleam
- Protect
- Calm Mind`
    },
    {
        verified: true,
        text: `Whimsicott @ Focus Sash
Ability: Prankster
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Moonblast
- Encore
- Tailwind
- Protect`
    },
    {
        verified: true,
        text: `Indeedee @ Choice Scarf
Ability: Psychic Surge
EVs: 2 Def / 32 SpA / 32 Spe
Modest Nature
- Expanding Force
- Dazzling Gleam
- Mystical Fire
- Trick`
    },
    {
        verified: true,
        text: `Indeedee-F @ Psychic Seed
Ability: Psychic Surge
EVs: 32 HP / 32 Def / 2 SpD
Relaxed Nature
- Psychic
- Trick Room
- Protect
- Follow Me`
    },
    {
        verified: true,
        text: `Basculegion @ Choice Scarf
Ability: Adaptability
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Last Respects
- Wave Crash
- Flip Turn
- Aqua Jet`
    },
    {
        verified: true,
        text: `Charizard-Mega-Y @ Charizardite Y
Ability: Solar Power
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Heat Wave
- Weather Ball
- Solar Beam
- Protect`
    },
    {
        verified: true,
        text: `Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Stomping Tantrum`
    },
    {
        verified: true,
        text: `Garchomp @ Life Orb
Ability: Rough Skin
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Stomping Tantrum`
    },
    {
        verified: true,
        text: `Aerodactyl @ Focus Sash
Ability: Unnerve
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Rock Slide
- Dual Wingbeat
- Tailwind
- Taunt`
    },
    {
        verified: true,
        text: `Aerodactyl-Mega @ Aerodactylite
Ability: Unnerve
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Rock Slide
- Dual Wingbeat
- Ice Fang
- Iron Head`
    },
    {
        verified: true,
        text: `Gardevoir-Mega @ Gardevoirite
Ability: Trace
EVs: 32 HP / 2 Def / 32 SpA
Modest Nature
- Hyper Voice
- Psyshock
- Expanding Force
- Trick Room`
    },
    {
        verified: true,
        text: `Armarouge @ Life Orb
Ability: Flash Fire
EVs: 29 HP / 32 SpA / 5 SpD
Quiet Nature
- Armor Cannon
- Expanding Force
- Heat Wave
- Trick Room`
    },
    {
        verified: true,
        text: `Garchomp-Mega-Z @ Garchompite Z
Ability: Rough Skin
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Draco Meteor
- Dragon Pulse
- Flamethrower
- Power Gem`
    },
    {
        verified: true,
        text: `Golisopod-Mega @ Golisopite
Ability: Emergency Exit
EVs: 32 HP / 32 Atk / 2 SpD
Brave Nature
- Leech Life
- Iron Head
- First Impression
- Sucker Punch`
    },
    {
        verified: true,
        text: `Dragonite @ Dragon Fang
Ability: Multiscale
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Dragon Claw
- Low Kick
- Extreme Speed
- Scale Shot`
    },
    {
        verified: true,
        text: `Dragonite-Mega @ Dragoninite
Ability: Multiscale
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Dragon Pulse
- Thunderbolt
- Heat Wave
- Ice Beam`
    },
    {
        verified: true,
        text: `Dragonite-Mega @ Dragoninite
Ability: Multiscale
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Draco Meteor
- Hurricane
- Extreme Speed
- Thunder`
    },
    {
        verified: true,
        text: `Gengar-Mega @ Gengarite
Ability: Cursed Body
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Shadow Ball
- Sludge Bomb
- Icy Wind
- Protect`
    },
    {
        verified: true,
        text: `Gengar-Mega @ Gengarite
Ability: Cursed Body
EVs: 32 HP / 9 Def / 1 SpA / 1 SpD / 23 Spe
Timid Nature
- Shadow Ball
- Sludge Bomb
- Perish Song
- Disable`
    },
    {
        verified: true,
        text: `Kingambit @ Black Glasses
Ability: Defiant
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Kowtow Cleave
- Iron Head
- Sucker Punch
- Low Kick`
    },
    {
        verified: true,
        text: `Kingambit @ Focus Sash
Ability: Defiant
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Kowtow Cleave
- Iron Head
- Sucker Punch
- Low Kick`
    },
    {
        verified: true,
        text: `Raichu-Mega-Y @ Raichunite Y
Ability: Lightning Rod
EVs: 32 HP / 11 Def / 23 Spe
Timid Nature
- Zap Cannon
- Focus Blast
- Fake Out
- Grass Knot`
    },
    {
        verified: true,
        text: `Raichu-Mega-X @ Raichunite X
Ability: Lightning Rod
EVs: 30 HP / 1 Def / 10 SpA / 25 Spe
Timid Nature
- Rising Voltage
- Volt Tackle
- Fake Out
- Volt Switch`
    },
    {
        verified: true,
        text: `Farigiraf @ Sitrus Berry
Ability: Armor Tail
EVs: 32 HP / 2 Def / 32 SpA
Quiet Nature
- Psychic
- Twin Beam
- Thunderbolt
- Trick Room`
    },
    {
        verified: true,
        text: `Farigiraf @ Colbur Berry
Ability: Armor Tail
EVs: 32 HP / 22 Def / 12 SpD
Bold Nature
- Psychic
- Thunderbolt
- Twin Beam
- Trick Room`
    },
    {
        verified: true,
        text: `Archaludon @ Leftovers
Ability: Stamina
EVs: 32 HP / 1 Def / 5 SpA / 25 SpD / 3 Spe
Modest Nature
- Electro Shot
- Flash Cannon
- Draco Meteor
- Dragon Pulse`
    },
    {
        verified: true,
        text: `Archaludon @ Chople Berry
Ability: Stamina
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Electro Shot
- Flash Cannon
- Dragon Pulse
- Aura Sphere`
    },
    {
        verified: true,
        text: `Pelipper @ Focus Sash
Ability: Drizzle
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Weather Ball
- Hurricane
- Muddy Water
- Tailwind`
    },
    {
        verified: true,
        text: `Pelipper @ Sitrus Berry
Ability: Drizzle
EVs: 31 HP / 1 Def / 5 SpA / 18 SpD / 11 Spe
Modest Nature
- Weather Ball
- Hurricane
- Wide Guard
- Helping Hand`
    },
    {
        verified: true,
        text: `Tyranitar @ Choice Scarf
Ability: Sand Stream
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Rock Slide
- Knock Off
- Ice Punch
- Low Kick`
    },
    {
        verified: true,
        text: `Tyranitar-Mega @ Tyranitarite
Ability: Sand Stream
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Rock Slide
- Knock Off
- High Horsepower
- Low Kick`
    },
    {
        verified: true,
        text: `Tyranitar-Mega @ Tyranitarite
Ability: Sand Stream
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Rock Slide
- Knock Off
- Dragon Dance
- Protect`
    },
    {
        verified: true,
        text: `Excadrill @ Focus Sash
Ability: Sand Rush
EVs: 32 Atk / 2 Def / 32 Spe
Adamant Nature
- High Horsepower
- Iron Head
- Rock Slide
- Earthquake`
    },
    {
        verified: true,
        text: `Excadrill-Mega @ Excadrite
Ability: Sand Rush
EVs: 32 Atk / 2 Def / 32 Spe
Jolly Nature
- High Horsepower
- Iron Head
- Rock Slide
- Earthquake`
    },
    {
        verified: true,
        text: `Sinistcha @ Sitrus Berry
Ability: Hospitality
EVs: 32 HP / 14 Def / 20 SpD
Bold Nature
- Matcha Gotcha
- Shadow Ball
- Rage Powder
- Trick Room`
    },
    {
        verified: true,
        text: `Grimmsnarl @ Light Clay
Ability: Prankster
EVs: 32 HP / 13 Def / 21 SpD
Careful Nature
- Reflect
- Light Screen
- Spirit Break
- Foul Play`
    },
    {
        verified: true,
        text: `Staraptor-Mega @ Staraptite
Ability: Intimidate
EVs: 32 Atk / 2 SpD / 32 Spe
Jolly Nature
- Close Combat
- Brave Bird
- Dual Wingbeat
- Roost`
    },
    {
        verified: true,
        text: `Gholdengo @ Life Orb
Ability: Good as Gold
EVs: 7 HP / 27 SpA / 32 Spe
Modest Nature
- Make It Rain
- Shadow Ball
- Thunderbolt
- Nasty Plot`
    },
    {
        verified: true,
        text: `Gholdengo @ Choice Scarf
Ability: Good as Gold
EVs: 1 HP / 32 SpA / 1 SpD / 32 Spe
Timid Nature
- Make It Rain
- Shadow Ball
- Power Gem
- Steel Beam`
    },
    {
        verified: true,
        text: `Sylveon @ Fairy Feather
Ability: Pixilate
EVs: 32 HP / 32 SpA / 2 Spe
Modest Nature
- Hyper Voice
- Hyper Beam
- Quick Attack
- Mystical Fire`
    },
    {
        verified: true,
        text: `Rotom-Wash @ Choice Scarf
Ability: Levitate
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Hydro Pump
- Electroweb
- Volt Switch
- Trick`
    },
    {
        verified: true,
        text: `Sableye @ Roseli Berry
Ability: Prankster
EVs: 32 HP / 2 Def / 32 SpD
Careful Nature
- Foul Play
- Fake Out
- Encore
- Will-O-Wisp`
    },
    {
        verified: true,
        text: `Rotom-Heat @ Choice Scarf
Ability: Levitate
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Overheat
- Electroweb
- Volt Switch
- Trick`
    },
    {
        verified: true,
        text: `Ninetales @ Choice Scarf
Ability: Drought
EVs: 1 HP / 1 Def / 32 SpA / 32 Spe
Modest Nature
- Heat Wave
- Solar Beam
- Overheat
- Fake Tears`
    },
    {
        verified: true,
        text: `Ninetales-Alola @ Never-Melt Ice
Ability: Snow Warning
EVs: 1 HP / 1 Def / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Freeze-Dry
- Icy Wind
- Moonblast`
    },
    {
        verified: true,
        text: `Ninetales-Alola @ Focus Sash
Ability: Snow Warning
EVs: 1 HP / 1 Def / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Icy Wind
- Aurora Veil
- Encore`
    },
    {
        verified: true,
        text: `Sneasler @ Psychic Seed
Ability: Unburden
EVs: 27 Atk / 7 SpD / 32 Spe
Jolly Nature
- Dire Claw
- Close Combat
- Throat Chop
- Rock Slide`
    },
    {
        verified: true,
        text: `Swampert-Mega @ Swampertite
Ability: Torrent
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Wave Crash
- High Horsepower
- Ice Punch
- Earthquake`
    },
    {
        verified: true,
        text: `Torkoal @ Charcoal
Ability: Drought
EVs: 32 HP / 32 SpA / 2 SpD
Quiet Nature
- Eruption
- Heat Wave
- Weather Ball
- Earth Power`
    },
    {
        verified: true,
        text: `Mawile-Mega @ Mawilite
Ability: Intimidate
EVs: 32 HP / 32 Atk / 2 SpD
Brave Nature
- Play Rough
- Sucker Punch
- Iron Head
- Rock Slide`
    },
    {
        verified: true,
        text: `Venusaur @ Focus Sash
Ability: Chlorophyll
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Leaf Storm
- Sludge Bomb
- Earth Power
- Sleep Powder`
    },
    {
        verified: true,
        text: `Venusaur-Mega @ Venusaurite
Ability: Chlorophyll
EVs: 32 HP / 32 SpA / 2 Spe
Modest Nature
- Energy Ball
- Sludge Bomb
- Earth Power
- Giga Drain`
    },
    {
        verified: true,
        text: `Kangaskhan-Mega @ Kangaskhanite
Ability: Scrappy
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Fake Out
- Double-Edge
- Sucker Punch
- Drain Punch`
    },
    {
        verified: true,
        text: `Kangaskhan-Mega @ Kangaskhanite
Ability: Scrappy
EVs: 32 HP / 32 Atk / 2 SpD
Brave Nature
- Fake Out
- Double-Edge
- Hammer Arm
- Ice Punch`
    },
    {
        verified: true,
        text: `Froslass-Mega @ Froslassite
Ability: Cursed Body
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Shadow Ball
- Thunderbolt
- Aurora Veil`
    },
    {
        verified: true,
        text: `Incineroar @ Life Orb
Ability: Intimidate
EVs: 29 HP / 32 Atk / 5 SpD
Brave Nature
- Flare Blitz
- Darkest Lariat
- Close Combat
- Fake Out`
    },
    {
        verified: true,
        text: `Absol-Mega-Z @ Absolite Z
Ability: Justified
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Night Slash
- Shadow Claw
- Close Combat
- Psycho Cut`
    },
    {
        verified: true,
        text: `Metagross-Mega @ Metagrossite
Ability: Clear Body
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Iron Head
- Psychic Fangs
- Body Press
- Ice Punch`
    },
    {
        verified: true,
        text: `Lucario-Mega-Z @ Lucarionite Z
Ability: Inner Focus
EVs: 31 HP / 2 Def / 8 SpA / 6 SpD / 19 Spe
Timid Nature
- Dark Pulse
- Aura Sphere
- Flash Cannon
- Calm Mind`
    },
    {
        verified: true,
        text: `Baxcalibur-Mega @ Baxcalibrite
Ability: Thermal Exchange
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Glaive Rush
- Icicle Crash
- Ice Shard
- High Horsepower`
    },
    {
        verified: true,
        text: `Primarina @ Mystic Water
Ability: Liquid Voice
EVs: 32 HP / 32 SpA / 2 Spe
Modest Nature
- Hyper Voice
- Moonblast
- Dazzling Gleam
- Ice Beam`
    },
    {
        verified: true,
        text: `Rillaboom @ Sitrus Berry
Ability: Grassy Surge
EVs: 32 HP / 15 Atk / 19 SpD
Adamant Nature
- Wood Hammer
- Grassy Glide
- U-turn
- Fake Out`
    },
    {
        verified: true,
        text: `Arcanine-Hisui @ Focus Sash
Ability: Rock Head
EVs: 1 HP / 32 Atk / 1 SpD / 32 Spe
Jolly Nature
- Flare Blitz
- Rock Slide
- Extreme Speed
- Head Smash`
    },
    {
        verified: true,
        text: `Arcanine-Hisui @ Choice Scarf
Ability: Intimidate
EVs: 1 HP / 32 Atk / 1 SpD / 32 Spe
Adamant Nature
- Flare Blitz
- Rock Slide
- Extreme Speed
- Head Smash`
    },
    {
        verified: true,
        text: `Volcarona @ Grassy Seed
Ability: Flame Body
EVs: 19 HP / 13 Def / 5 SpA / 1 SpD / 28 Spe
Modest Nature
- Heat Wave
- Giga Drain
- Fiery Dance
- Quiver Dance`
    },
    {
        verified: true,
        text: `Volcarona @ Rocky Helmet
Ability: Flame Body
EVs: 32 HP / 32 Def / 2 SpD
Bold Nature
- Overheat
- Struggle Bug
- Rage Powder
- Tailwind`
    },
    {
        verified: true,
        text: `Milotic @ Leftovers
Ability: Competitive
EVs: 32 HP / 32 Def / 2 SpD
Bold Nature
- Scald
- Icy Wind
- Ice Beam
- Recover`
    },
    {
        verified: true,
        text: `Talonflame @ Sharp Beak
Ability: Gale Wings
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Flare Blitz
- Brave Bird
- Dual Wingbeat
- Tailwind`
    },
    {
        verified: true,
        text: `Maushold @ Chople Berry
Ability: Friend Guard
EVs: 32 HP / 2 Def / 32 Spe
Jolly Nature
- Super Fang
- Feint
- Follow Me
- Taunt`
    },
    {
        verified: true,
        text: `Blastoise-Mega @ Blastoisinite
Ability: Rain Dish
EVs: 32 HP / 32 SpA / 2 SpD
Quiet Nature
- Water Spout
- Dark Pulse
- Ice Beam
- Fake Out`
    },
    {
        verified: true,
        text: `Blastoise-Mega @ Blastoisinite
Ability: Rain Dish
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Water Spout
- Dark Pulse
- Aura Sphere
- Ice Beam`
    },
    {
        verified: true,
        text: `Typhlosion-Hisui @ Choice Scarf
Ability: Frisk
EVs: 1 HP / 1 Def / 32 SpA / 32 Spe
Modest Nature
- Eruption
- Shadow Ball
- Heat Wave
- Overheat`
    },
    {
        verified: true,
        text: `Politoed @ Choice Scarf
Ability: Drizzle
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Weather Ball
- Icy Wind
- Muddy Water
- Ice Beam`
    },
    {
        verified: true,
        text: `Politoed @ Leftovers
Ability: Drizzle
EVs: 32 HP / 32 Def / 2 SpD
Calm Nature
- Weather Ball
- Icy Wind
- Helping Hand
- Perish Song`
    },
    {
        verified: true,
        text: `Meganium-Mega @ Meganiumite
Ability: Overgrow
EVs: 32 HP / 32 SpA / 2 Spe
Modest Nature
- Solar Beam
- Dazzling Gleam
- Weather Ball
- Earth Power`
    },
    {
        verified: true,
        text: `Steelix-Mega @ Steelixite
Ability: Sheer Force
EVs: 32 HP / 6 Atk / 1 Def / 27 SpD
Brave Nature
- High Horsepower
- Heavy Slam
- Body Press
- Wide Guard`
    },
    {
        verified: true,
        text: `Camerupt-Mega @ Cameruptite
Ability: Solid Rock
EVs: 32 HP / 2 Def / 32 SpA
Quiet Nature
- Earth Power
- Heat Wave
- Eruption
- Ancient Power`
    },
    {
        verified: true,
        text: `Gallade @ Focus Sash
Ability: Sharpness
EVs: 32 HP / 32 Atk / 2 Def
Brave Nature
- Sacred Sword
- Psycho Cut
- Wide Guard
- Trick Room`
    },
    {
        verified: true,
        text: `Mamoswine @ Focus Sash
Ability: Oblivious
EVs: 32 Atk / 2 SpD / 32 Spe
Adamant Nature
- Ice Shard
- High Horsepower
- Icicle Crash
- Rock Slide`
    },
    {
        verified: true,
        text: `Samurott-Hisui @ Choice Scarf
Ability: Sharpness
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Sacred Sword
- Aqua Cutter
- Night Slash
- Flip Turn`
    },
    {
        verified: true,
        text: `Scovillain-Mega @ Scovillainite
Ability: Moody
EVs: 30 HP / 18 Def / 18 SpD
Calm Nature
- Overheat
- Giga Drain
- Rage Powder
- Leech Seed`
    },
    {
        verified: true,
        text: `Hydreigon @ Choice Scarf
Ability: Levitate
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Dark Pulse
- Draco Meteor
- Earth Power
- Flamethrower`
    },
    {
        verified: true,
        text: `Zoroark-Hisui @ Focus Sash
Ability: Illusion
EVs: 1 HP / 1 Def / 32 SpA / 32 Spe
Timid Nature
- Hyper Voice
- Bitter Malice
- Icy Wind
- Psychic`
    },
    {
        verified: true,
        text: `Pyroar-Mega @ Pyroarite
Ability: Unnerve
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Overheat
- Solar Beam
- Protect`
    },
    {
        verified: true,
        text: `Delphox-Mega @ Delphoxite
Ability: Blaze
EVs: 1 HP / 1 Def / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Psychic
- Psyshock
- Dazzling Gleam`
    },
    {
        verified: true,
        text: `Lycanroc-Dusk @ Focus Sash
Ability: Tough Claws
EVs: 1 HP / 32 Atk / 1 Def / 32 Spe
Adamant Nature
- Rock Slide
- Close Combat
- Accelerock
- Psychic Fangs`
    },
    {
        verified: true,
        text: `Kommo-o @ Leftovers
Ability: Soundproof
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Clanging Scales
- Aura Sphere
- Vacuum Wave
- Clangorous Soul`
    },
    {
        verified: true,
        text: `Kommo-o @ Leftovers
Ability: Soundproof
EVs: 32 HP / 32 Def / 2 Spe
Bold Nature
- Body Press
- Flamethrower
- Draco Meteor
- Iron Defense`
    },
    {
        verified: true,
        text: `Corviknight @ Leftovers
Ability: Mirror Armor
EVs: 32 HP / 32 Def / 2 SpD
Impish Nature
- Brave Bird
- Body Press
- Roost
- Tailwind`
    },
    {
        verified: true,
        text: `Hatterene @ Life Orb
Ability: Magic Bounce
EVs: 32 HP / 2 Def / 32 SpA
Quiet Nature
- Psyshock
- Dazzling Gleam
- Expanding Force
- Trick Room`
    },
    {
        verified: true,
        text: `Kleavor @ Choice Scarf
Ability: Sharpness
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Stone Axe
- Close Combat
- Rock Slide
- U-turn`
    },
    {
        verified: true,
        text: `Pawmot @ Life Orb
Ability: Iron Fist
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Double Shock
- Close Combat
- Ice Punch
- Fake Out`
    },
    {
        verified: true,
        text: `Pawmot @ Focus Sash
Ability: Iron Fist
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Double Shock
- Close Combat
- Revival Blessing
- Fake Out`
    },
    {
        verified: true,
        text: `Dragapult @ Focus Sash
Ability: Clear Body
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Dragon Darts
- Phantom Force
- Psychic Fangs
- Will-O-Wisp`
    },
    {
        verified: true,
        text: `Ceruledge @ Colbur Berry
Ability: Flash Fire
EVs: 27 HP / 20 Atk / 18 Def / 1 SpD
Adamant Nature
- Bitter Blade
- Shadow Sneak
- Bulk Up
- Protect`
    },
    {
        verified: true,
        text: `Palafin-Hero @ Leftovers
Ability: Zero to Hero
EVs: 32 HP / 32 Atk / 2 Spe
Adamant Nature
- Jet Punch
- Wave Crash
- Drain Punch
- Bulk Up`
    },
    {
        verified: true,
        text: `Glimmora @ Focus Sash
Ability: Toxic Debris
EVs: 1 HP / 32 SpA / 1 SpD / 32 Spe
Modest Nature
- Power Gem
- Sludge Bomb
- Earth Power
- Energy Ball`
    },
    {
        verified: true,
        text: `Glimmora-Mega @ Glimmoranite
Ability: Toxic Debris
EVs: 1 HP / 32 SpA / 1 SpD / 32 Spe
Timid Nature
- Power Gem
- Sludge Bomb
- Sludge Wave
- Earth Power`
    },
    {
        verified: true,
        text: `Annihilape @ Leftovers
Ability: Defiant
EVs: 24 HP / 25 Atk / 8 Def / 7 SpD / 2 Spe
Adamant Nature
- Rage Fist
- Drain Punch
- Bulk Up
- Protect`
    },
    {
        verified: true,
        text: `Annihilape @ Choice Scarf
Ability: Defiant
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Shadow Claw
- Close Combat
- U-turn
- Rock Slide`
    },
    {
        verified: false,
        text: `Regidrago @ Life Orb
Ability: Dragon's Maw
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Dragon Energy
- Draco Meteor
- Earth Power
- Protect`
    },
    {
        verified: false,
        text: `Whimsicott @ Focus Sash
Ability: Prankster
EVs: 32 HP / 2 SpD / 32 Spe
Timid Nature
- Moonblast
- Tailwind
- Encore
- Charm`
    },
    {
        verified: false,
        text: `Staraptor @ Staraptite
Ability: Intimidate
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Close Combat
- Brave Bird
- Roost
- Protect`
    },
    {
        verified: false,
        text: `Indeedee-F @ Rocky Helmet
Ability: Psychic Surge
EVs: 32 HP / 28 Def / 2 SpA / 4 SpD
Bold Nature
- Follow Me
- Helping Hand
- Trick Room
- Psychic`
    },
    {
        verified: false,
        text: `Gardevoir @ Gardevoirite
Ability: Synchronize
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Hyper Voice
- Expanding Force
- Thunderbolt
- Protect`
    },
    {
        verified: false,
        text: `Heatran @ Assault Vest
Ability: Flash Fire
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Heat Wave
- Flash Cannon
- Earth Power
- Power Gem`
    },
    {
        verified: false,
        text: `Froslass @ Froslassite
Ability: Cursed Body
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Shadow Ball
- Aurora Veil
- Protect`
    },
    {
        verified: false,
        text: `Rillaboom @ Life Orb
Ability: Grassy Surge
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Grassy Glide
- Wood Hammer
- Fake Out
- High Horsepower`
    },
    {
        verified: false,
        text: `Sneasler @ Grassy Seed
Ability: Unburden
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Close Combat
- Dire Claw
- Fake Out
- Protect`
    },
    {
        verified: false,
        text: `Regieleki @ Focus Sash
Ability: Transistor
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Thunderbolt
- Volt Switch
- Electroweb
- Protect`
    },
    {
        verified: false,
        text: `Heatran @ Shuca Berry
Ability: Flash Fire
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Heat Wave
- Earth Power
- Heavy Slam
- Protect`
    },
    {
        verified: false,
        text: `Staraptor @ Staraptite
Ability: Intimidate
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Brave Bird
- Close Combat
- Tailwind
- Protect`
    },
    {
        verified: false,
        text: `Zangoose @ Toxic Orb
Ability: Toxic Boost
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Facade
- Knock Off
- Protect
- Fake Out`
    },
    {
        verified: false,
        text: `Incineroar @ Sitrus Berry
Ability: Intimidate
EVs: 32 HP / 2 Atk / 4 Def / 28 SpD
Careful Nature
- Flare Blitz
- Darkest Lariat
- Parting Shot
- Fake Out`
    },
    {
        verified: false,
        text: `Sneasler @ White Herb
Ability: Unburden
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Close Combat
- Dire Claw
- Protect
- Fake Out`
    },
    {
        verified: false,
        text: `Zoroark-Hisui @ Life Orb
Ability: Illusion
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Hyper Voice
- Bitter Malice
- Protect
- Nasty Plot`
    },
    {
        verified: false,
        text: `Primarina @ Leftovers
Ability: Liquid Voice
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Hyper Voice
- Moonblast
- Haze
- Protect`
    },
    {
        verified: false,
        text: `Regidrago @ Dragon Fang
Ability: Dragon's Maw
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Dragon Energy
- Draco Meteor
- Earth Power
- Protect`
    },
    {
        verified: false,
        text: `Kingambit @ Black Glasses
Ability: Defiant
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- Kowtow Cleave
- Sucker Punch
- Iron Head
- Protect`
    },
    {
        verified: false,
        text: `Terrakion @ Life Orb
Ability: Justified
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Rock Slide
- Close Combat
- Head Smash
- Protect`
    },
    {
        verified: false,
        text: `Delphox @ Delphoxite
Ability: Magician
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Nasty Plot
- Psychic
- Protect`
    },
    {
        verified: false,
        text: `Latios @ Life Orb
Ability: Levitate
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Draco Meteor
- Luster Purge
- Tailwind
- Protect`
    },
    {
        verified: false,
        text: `Annihilape @ Sitrus Berry
Ability: Defiant
EVs: 32 HP / 2 Atk / 4 Def / 28 SpD
Careful Nature
- Drain Punch
- Rage Fist
- Bulk Up
- Protect`
    },
    {
        verified: false,
        text: `Raichu @ Raichunite Y
Ability: Lightning Rod
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Zap Cannon
- Focus Blast
- Fake Out
- Protect`
    },
    {
        verified: false,
        text: `Rillaboom @ Assault Vest
Ability: Grassy Surge
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- Wood Hammer
- Grassy Glide
- High Horsepower
- Fake Out`
    },
    {
        verified: false,
        text: `Ninetales-Alola @ Light Clay
Ability: Snow Warning
EVs: 32 HP / 2 SpD / 32 Spe
Timid Nature
- Blizzard
- Aurora Veil
- Encore
- Disable`
    },
    {
        verified: false,
        text: `Heatran @ Heatranite
Ability: Flash Fire
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Heat Wave
- Heavy Slam
- Earth Power
- Protect`
    },
    {
        verified: false,
        text: `Kingambit @ Life Orb
Ability: Defiant
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- Sucker Punch
- Kowtow Cleave
- Swords Dance
- Protect`
    },
    {
        verified: false,
        text: `Sneasler @ Grassy Seed
Ability: Unburden
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Close Combat
- Dire Claw
- Swords Dance
- Protect`
    },
    {
        verified: false,
        text: `Meganium @ Meganiumite
Ability: Overgrow
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Solar Beam
- Dazzling Gleam
- Weather Ball
- Protect`
    },
    {
        verified: false,
        text: `Latias @ Rocky Helmet
Ability: Levitate
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Draco Meteor
- Recover
- Mist Ball
- Tailwind`
    },
    {
        verified: false,
        text: `Heatran @ Heatranite
Ability: Flash Fire
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Heat Wave
- Flash Cannon
- Earth Power
- Protect`
    },
    {
        verified: false,
        text: `Gholdengo @ Choice Specs
Ability: Good as Gold
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Make It Rain
- Shadow Ball
- Power Gem
- Trick`
    },
    {
        verified: false,
        text: `Sneasler @ White Herb
Ability: Pressure
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Close Combat
- Gunk Shot
- Rock Tomb
- Protect`
    },
    {
        verified: false,
        text: `Rillaboom @ Assault Vest
Ability: Overgrow
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- Grassy Glide
- Wood Hammer
- High Horsepower
- Fake Out`
    },
    {
        verified: false,
        text: `Scovillain @ Scovillainite
Ability: Moody
EVs: 32 HP / 4 Def / 2 SpA / 28 SpD
Calm Nature
- Overheat
- Giga Drain
- Rage Powder
- Protect`
    },
    {
        verified: false,
        text: `Gholdengo @ Metal Coat
Ability: Good as Gold
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Make It Rain
- Shadow Ball
- Nasty Plot
- Protect`
    },
    {
        verified: false,
        text: `Whimsicott @ Focus Sash
Ability: Prankster
EVs: 32 HP / 2 SpD / 32 Spe
Timid Nature
- Moonblast
- Beat Up
- Tailwind
- Protect`
    },
    {
        verified: false,
        text: `Terrakion @ Choice Band
Ability: Justified
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Close Combat
- Rock Slide
- Poison Jab
- Stomping Tantrum`
    },
    {
        verified: false,
        text: `Basculegion @ Sitrus Berry
Ability: Adaptability
EVs: 16 HP / 32 Atk / 2 Def / 16 Spe
Adamant Nature
- Wave Crash
- Last Respects
- Aqua Jet
- Protect`
    },
    {
        verified: false,
        text: `Regieleki @ Life Orb
Ability: Transistor
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Protect
- Thunder
- Electroweb
- Volt Switch`
    },
    {
        verified: false,
        text: `Swampert @ Swampertite
Ability: Damp
EVs: 32 HP / 32 Atk / 2 Def
Adamant Nature
- Protect
- Wave Crash
- High Horsepower
- Ice Punch`
    },
    {
        verified: false,
        text: `Basculegion @ Choice Band
Ability: Swift Swim
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Flip Turn
- Aqua Jet
- Wave Crash
- Last Respects`
    },
    {
        verified: false,
        text: `Pelipper @ Focus Sash
Ability: Drizzle
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Wide Guard
- Tailwind
- Hurricane
- Weather Ball`
    },
    {
        verified: false,
        text: `Archaludon @ Assault Vest
Ability: Stamina
EVs: 32 HP / 4 Def / 2 SpA / 28 SpD
Calm Nature
- Flash Cannon
- Dragon Pulse
- Electro Shot
- Snarl`
    },
    {
        verified: false,
        text: `Tsareena @ Wide Lens
Ability: Queenly Majesty
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Protect
- Power Whip
- Triple Axel
- Taunt`
    },
    {
        verified: false,
        text: `Klefki @ Focus Sash
Ability: Prankster
EVs: 32 HP / 2 SpD / 32 Spe
Modest Nature
- Protect
- Metal Sound
- Dazzling Gleam
- Thunder Wave`
    },
    {
        verified: false,
        text: `Froslass @ Froslassite
Ability: Snow Cloak
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Aurora Veil
- Protect
- Shadow Ball`
    },
    {
        verified: false,
        text: `Regice @ Choice Specs
Ability: Ice Body
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Thunderbolt
- Blizzard
- Icy Wind
- Ancient Power`
    },
    {
        verified: false,
        text: `Sneasler @ White Herb
Ability: Unburden
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Close Combat
- Dire Claw
- Fake Out
- Protect`
    },
    {
        verified: false,
        text: `Scovillain @ Scovillainite
Ability: Moody
EVs: 32 HP / 28 Def / 2 SpA / 4 SpD
Bold Nature
- Giga Drain
- Overheat
- Rage Powder
- Protect`
    },
    {
        verified: false,
        text: `Tyranitar @ Assault Vest
Ability: Sand Stream
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Ice Punch
- Low Kick
- Knock Off
- Rock Slide`
    },
    {
        verified: false,
        text: `Excadrill @ Focus Sash
Ability: Sand Rush
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Protect
- High Horsepower
- Rock Slide
- Iron Head`
    },
    {
        verified: false,
        text: `Gholdengo @ Choice Specs
Ability: Good as Gold
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Make It Rain
- Shadow Ball
- Dazzling Gleam
- Psychic`
    },
    {
        verified: false,
        text: `Rotom-Wash @ Leftovers
Ability: Levitate
EVs: 32 HP / 28 Def / 2 SpA / 4 SpD
Bold Nature
- Will-O-Wisp
- Hydro Pump
- Thunderbolt
- Nasty Plot`
    },
    {
        verified: false,
        text: `Rillaboom @ Life Orb
Ability: Grassy Surge
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Fake Out
- Grassy Glide
- Wood Hammer
- U-turn`
    },
    {
        verified: false,
        text: `Farigiraf @ Grassy Seed
Ability: Armor Tail
EVs: 32 HP / 16 Def / 2 SpA / 16 SpD
Quiet Nature
- Trick Room
- Psychic
- Protect
- Helping Hand`
    },
    {
        verified: false,
        text: `Camerupt @ Cameruptite
Ability: Solid Rock
EVs: 32 HP / 32 SpA / 2 SpD
Quiet Nature
- Earth Power
- Heat Wave
- Protect
- Ancient Power`
    },
    {
        verified: false,
        text: `Primarina @ Leftovers
Ability: Liquid Voice
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Hyper Voice
- Moonblast
- Calm Mind
- Protect`
    },
    {
        verified: false,
        text: `Regidrago @ Choice Scarf
Ability: Dragon's Maw
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Dragon Energy
- Draco Meteor
- Earth Power
- Dragon Pulse`
    },
    {
        verified: false,
        text: `Regieleki @ Life Orb
Ability: Transistor
EVs: 2 HP / 32 SpA / 32 Spe
Rash Nature
- Volt Switch
- Thunderbolt
- Wild Charge
- Protect`
    },
    {
        verified: false,
        text: `Terrakion @ Life Orb
Ability: Justified
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Rock Slide
- Sacred Sword
- High Horsepower
- Protect`
    },
    {
        verified: false,
        text: `Indeedee @ Choice Scarf
Ability: Psychic Surge
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Expanding Force
- Trick
- Mystical Fire
- Helping Hand`
    },
    {
        verified: false,
        text: `Gholdengo @ Choice Specs
Ability: Good as Gold
EVs: 16 HP / 32 SpA / 2 SpD / 16 Spe
Modest Nature
- Make It Rain
- Shadow Ball
- Power Gem
- Thunderbolt`
    }
];

let popularSetsIndex = null;

// Builds { apiId: [{ slot, verified }, ...] } once allPokemons is ready. Lazy
// because resolvePokemonForImport needs the full Pokédex loaded to match names.
function buildPopularSetsIndex() {
    if (popularSetsIndex) return popularSetsIndex;
    // Ojo: hay que esperar a pokemonDataReady (no solo a que allPokemons tenga
    // algo), porque loadPokemons() llena allPokemons con la lista base ANTES de
    // que loadVariantForms() le agregue las Megas. Si este índice se arma y
    // cachea con esa lista incompleta, "Salamence @ Salamencite" resuelve a la
    // Salamence base en vez de a Mega Salamence, y como el resultado queda
    // cacheado para siempre, el error persiste el resto de la sesión aunque las
    // Megas terminen de cargar después.
    if (!pokemonDataReady) return {};

    popularSetsIndex = {};
    POPULAR_SET_ENTRIES.forEach((entry) => {
        const parsed = parseOneSetBlock(entry.text);
        if (!parsed) return;
        const { slot } = buildSlotFromParsedSet(parsed);
        if (!slot || !slot.pokemon) return;

        const apiId = slot.pokemon.apiId;
        if (!popularSetsIndex[apiId]) popularSetsIndex[apiId] = [];
        popularSetsIndex[apiId].push({ slot, verified: entry.verified });
    });

    return popularSetsIndex;
}

const dexSetsState = { term: '', selectedApiId: null };

const DEX_SETS_ONLY_WITH_SETS = true;

function renderPopularSetsList() {
    const listEl = dexListEl('sets');
    if (!listEl) return;

    if (!pokemonDataReady) {
        listEl.innerHTML = '<p class="dex-status">Loading Pokémon...</p>';
        return;
    }

    const index = buildPopularSetsIndex();
    const term = dexSetsState.term.trim().toLowerCase();
    const matchesTerm = (p) => term === '' || p.name.toLowerCase().includes(term) || p.id.toLowerCase().includes(term);

    // Con DEX_SETS_ONLY_WITH_SETS en true la lista muestra SOLO los Pokémon que
    // ya tienen algún set cargado en POPULAR_SET_ENTRIES: en cuanto se agrega un
    // set de un Pokémon nuevo, aparece solo. Los demás siguen existiendo, solo
    // están ocultos. Para volver a ver todos, ponerlo en false.
    const matches = DEX_SETS_ONLY_WITH_SETS
        ? allPokemons.filter((p) => index[p.apiId]).filter(matchesTerm)
        : allPokemons.filter((p) => isFinalEvolution(p)).filter(matchesTerm).slice(0, 60);

    if (matches.length === 0) {
        listEl.innerHTML = '<p class="dex-status">No results.</p>';
        return;
    }

    listEl.innerHTML = matches.map((p) => `
        <button type="button" class="dex-list-item ${dexSetsState.selectedApiId === p.apiId ? 'active' : ''}"
            data-dex-set-pick="${p.apiId}">
            ${p.name}${index[p.apiId] ? ' <span class="dex-has-set" title="Curated set available">●</span>' : ''}
        </button>
    `).join('');
}

function renderPopularSetDetail(apiId) {
    dexSetsState.selectedApiId = apiId;
    renderPopularSetsList();

    const detailEl = dexDetailEl('sets');
    if (!detailEl) return;

    const pokemon = allPokemons.find((p) => p.apiId === apiId);
    if (!pokemon) return;

    const entries = buildPopularSetsIndex()[apiId];

    if (!entries || entries.length === 0) {
        detailEl.innerHTML = `
            <div class="dex-block">
                <div class="dex-detail-header">
                    <button type="button" class="dex-sprite-button" data-dex-open-pokemon="${apiId}"
                        title="See ${pokemon.name}'s full details" aria-label="See ${pokemon.name}'s full details">
                        <img class="dex-detail-sprite" src="${pokemon.image}" alt="${pokemon.name}" />
                    </button>
                    <h3>${pokemon.name}</h3>
                </div>
                <p>No curated set for ${pokemon.name} yet. You can paste a real one in Damage Calc → Import, and it'll be saved to your team from there.</p>
            </div>
        `;
        return;
    }

    detailEl.innerHTML = entries.map((entry, entryIndex) => {
        const slot = entry.slot;
        const movesHtml = slot.moves
            .filter((moveSlot) => moveSlot.name)
            .map((moveSlot) => `<li>${capitalizeWords(moveSlot.name)}</li>`)
            .join('') || '<li>—</li>';

        const spHtml = STAT_KEYS.map((key) => `
            <div class="dex-fact">
                <span>${translateStatName(key)}</span>
                <strong>${slot.sp[key]}</strong>
            </div>
        `).join('');

        return `
            <div class="dex-block popular-set-card">
                <div class="dex-detail-header">
                    <button type="button" class="dex-sprite-button" data-dex-open-pokemon="${apiId}"
                        title="See ${pokemon.name}'s full details" aria-label="See ${pokemon.name}'s full details">
                        <img class="dex-detail-sprite" src="${pokemon.image}" alt="${pokemon.name}" />
                    </button>
                    <h3>${pokemon.name}</h3>
                    ${!entry.verified ? '<span class="dex-set-estimate">Estimated spread</span>' : ''}
                </div>
                <div class="dex-facts">
                    <div class="dex-fact"><span>Ability</span><strong>${capitalizeWords(slot.abilityName || '—')}</strong></div>
                    <div class="dex-fact"><span>Item</span><strong>${slot.item || (pokemon.isMega ? 'Mega Stone' : '—')}</strong></div>
                    <div class="dex-fact"><span>Nature</span><strong>${NATURE_LABELS_EN[slot.natureKey]}</strong></div>
                </div>
                <div class="dex-block">
                    <h4>Stat Points (of 66)</h4>
                    <div class="dex-facts">${spHtml}</div>
                </div>
                <div class="dex-block">
                    <h4>Moves</h4>
                    <ul class="dex-move-list">${movesHtml}</ul>
                </div>
                <div class="dex-chip-row">
                    <button type="button" class="dex-load-btn" data-load-popular-set="${apiId}" data-entry-index="${entryIndex}" data-target-slot="0">Load into Slot 1</button>
                    <button type="button" class="dex-load-btn" data-load-popular-set="${apiId}" data-entry-index="${entryIndex}" data-target-slot="1">Load into Slot 2</button>
                </div>
            </div>
        `;
    }).join('');
}

function initDexTab() {
    if (!dexInitialized) {
        dexInitialized = true;
        Object.keys(DEX_SECTIONS).forEach((section) => {
            renderDexEmptyState(section);
        });
        renderPopularSetsList();
    }
    // Only the visible section needs its index; the others load when opened.
    const activeBtn = document.querySelector('.dex-subtab-btn.active');
    const activeSection = activeBtn ? activeBtn.dataset.dexSubtab : 'moves';
    if (DEX_SECTIONS[activeSection]) {
        loadDexIndex(activeSection);
    }
    if (activeSection === 'sets') {
        renderPopularSetsList();
    }
}

document.querySelectorAll('.dex-subtab-btn').forEach((button) => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.dex-subtab-btn').forEach((btn) => {
            btn.classList.toggle('active', btn === button);
            btn.setAttribute('aria-selected', btn === button ? 'true' : 'false');
        });

        const target = button.dataset.dexSubtab;
        document.getElementById('dexSectionMoves').classList.toggle('hidden', target !== 'moves');
        document.getElementById('dexSectionItems').classList.toggle('hidden', target !== 'items');
        document.getElementById('dexSectionAbilities').classList.toggle('hidden', target !== 'abilities');
        document.getElementById('dexSectionSets').classList.toggle('hidden', target !== 'sets');

        if (DEX_SECTIONS[target]) {
            loadDexIndex(target);
            renderDexEmptyState(target);
        }

        if (target === 'sets') {
            renderPopularSetsList();
        }
    });
});

document.getElementById('dexView').addEventListener('input', (event) => {
    const searchInput = event.target.closest('[data-dex-search]');
    if (!searchInput) return;
    const section = searchInput.dataset.dexSearch;

    if (section === 'sets') {
        dexSetsState.term = searchInput.value;
        renderPopularSetsList();
        return;
    }

    dexState[section].term = searchInput.value;
    renderDexList(section);
});

document.getElementById('dexView').addEventListener('click', (event) => {
    const pickBtn = event.target.closest('[data-dex-pick]');
    if (pickBtn) {
        selectDexEntry(pickBtn.dataset.dexPick, pickBtn.dataset.dexName);
        return;
    }

    const setPickBtn = event.target.closest('[data-dex-set-pick]');
    if (setPickBtn) {
        renderPopularSetDetail(Number(setPickBtn.dataset.dexSetPick));
        return;
    }

    const loadSetBtn = event.target.closest('[data-load-popular-set]');
    if (loadSetBtn) {
        const apiId = Number(loadSetBtn.dataset.loadPopularSet);
        const entryIndex = Number(loadSetBtn.dataset.entryIndex);
        const targetSlot = Number(loadSetBtn.dataset.targetSlot);
        const entry = (buildPopularSetsIndex()[apiId] || [])[entryIndex];

        if (entry) {
            // Los sets curados son de Champions: pasamos a ese modo ANTES de
            // escribir en el slot, para no meterlos en el estado del modo Random.
            setDamageMode('champions');
            damageSlots[targetSlot] = JSON.parse(JSON.stringify(entry.slot));
            damageSlots[targetSlot].setIndex = entryIndex;
            syncAbilityFieldEffects();
            document.querySelector('.tab-btn[data-tab="damage"]').click();
            document.querySelector('.damage-subtab-btn[data-damage-subtab="setup"]').click();
        }
        return;
    }

    const openPokemonBtn = event.target.closest('[data-dex-open-pokemon]');
    if (openPokemonBtn) {
        const apiId = Number(openPokemonBtn.dataset.dexOpenPokemon);
        const pokemon = allPokemons.find((p) => p.apiId === apiId);
        if (pokemon) {
            openPokemonModal(pokemon);
        }
    }
});

// Filtro de texto dentro de "Pokémon that can learn this move" (Dex > Moves).
document.addEventListener('input', (event) => {
    const filterInput = event.target.closest('[data-dex-learners-filter]');
    if (!filterInput) return;
    applyDexHolderFilters(filterInput.closest('.dex-block'));
});

// Botón "Final evolutions only" (Dex > Moves y Dex > Abilities).
document.getElementById('dexView').addEventListener('click', async (event) => {
    const toggle = event.target.closest('[data-dex-final-toggle]');
    if (!toggle) return;
    dexFinalOnly = !dexFinalOnly;
    if (dexFinalOnly && !evolutionDataLoaded) {
        await ensureEvolutionDataLoaded();
    }
    refreshDexFinalFilters();
});

loadPokemons();
renderDamageImportPanel();

// Kicked off in parallel with loadPokemons() (not awaited) so the evolution
// chains are likely already cached by the time the user reaches the Damage
// Calc or Popular Sets tabs and actually needs the filter.
ensureEvolutionDataLoaded().then(() => {
    renderPopularSetsList();
});
