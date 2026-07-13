// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MonadDeskGarden
/// @notice Office break farming MVP for Monad Testnet. Timers and reminders stay off-chain; key confirmations become on-chain records.
contract MonadDeskGarden {
    uint8 public constant PLOT_COUNT = 4;
    uint16 public constant MAX_STAT = 100;
    uint64 public constant MIN_BREAK_INTERVAL = 1 minutes;
    uint64 public constant SAME_BREAK_COOLDOWN = 3 minutes;
    uint8 public constant DAILY_HELP_WATER_LIMIT = 3;

    enum BreakType {
        EyeRest,
        Hydration,
        Stretch,
        Walk
    }

    enum CropType {
        None,
        Blueberry,
        Tomato,
        Carrot,
        Strawberry
    }

    enum GrowthStage {
        Empty,
        Seed,
        Sprout,
        Growing,
        Flowering,
        Fruiting,
        Mature
    }

    enum WeatherType {
        None,
        Sunny,
        Rainy,
        HeavyRain,
        Hot,
        Cold,
        Windy
    }

    enum ItemType {
        SeedPack,
        AutoWaterTicket,
        WeatherShield,
        CharacterAccessory,
        TimerTheme,
        FarmDecoration
    }

    struct Plot {
        CropType cropType;
        GrowthStage stage;
        uint16 growth;
        uint16 health;
        uint16 moisture;
        uint32 completedBreaks;
        uint64 plantedAt;
        uint64 lastWateredAt;
        uint64 maturedAt;
        bool stolen;
    }

    struct Garden {
        bool exists;
        string city;
        uint16 dailyBreakGoal;
        uint32 totalBreaks;
        uint32 streakDays;
        uint32 gardenPoints;
        uint64 lastBreakAt;
        uint64 lastWeatherAppliedAt;
    }

    struct DailyStats {
        uint32 day;
        uint16 eyeRestCount;
        uint16 hydrationCount;
        uint16 stretchCount;
        uint16 walkCount;
        uint16 skippedCount;
    }

    struct Inventory {
        uint32 blueberries;
        uint32 tomatoes;
        uint32 carrots;
        uint32 strawberries;
    }

    struct Items {
        uint32 seedPacks;
        uint32 autoWaterTickets;
        uint32 weatherShields;
        uint32 characterAccessories;
        uint32 timerThemes;
        uint32 farmDecorations;
    }

    struct Character {
        uint16 level;
        uint32 experience;
        uint16 affection;
        uint16 mood;
        uint16 energy;
        uint8 autoWaterUses;
        uint8 weatherShieldUses;
        uint8 equippedAccessory;
    }

    mapping(address => Garden) public gardens;
    mapping(address => mapping(uint8 => Plot)) public plots;
    mapping(address => DailyStats) public dailyStats;
    mapping(address => Inventory) public inventories;
    mapping(address => Items) public items;
    mapping(address => Character) public characters;

    mapping(address => mapping(uint8 => uint64)) public lastBreakTypeAt;
    mapping(address => mapping(uint32 => uint8)) public helpWaterCountByDay;
    mapping(address => uint32) public lastGoalCompletedDay;
    mapping(address => mapping(bytes32 => bool)) public unlockedAchievements;

    event GardenCreated(address indexed user, string city, uint16 dailyBreakGoal);
    event CityUpdated(address indexed user, string city);
    event DailyBreakGoalUpdated(address indexed user, uint16 dailyBreakGoal);
    event BreakCompleted(address indexed user, BreakType breakType, uint32 totalBreaks);
    event CropPlanted(address indexed user, uint8 indexed plotId, CropType cropType);
    event PlotWatered(address indexed user, uint8 indexed plotId);
    event WeatherApplied(address indexed user, WeatherType weatherType);
    event CropHarvested(address indexed user, uint8 indexed plotId, CropType cropType, uint16 amount);
    event CharacterFed(address indexed user, CropType cropType, uint16 amount);
    event CharacterLeveledUp(address indexed user, uint16 newLevel);
    event ItemExchanged(address indexed user, ItemType itemType, uint16 quantity);
    event CropsGifted(address indexed sender, address indexed recipient, CropType cropType, uint16 amount);
    event FriendHelpedWater(address indexed helper, address indexed owner, uint8 indexed plotId);
    event AutoWaterUsed(address indexed user, uint8 indexed plotId);
    event AchievementUnlocked(address indexed user, bytes32 indexed achievementId);

    error GardenAlreadyExists();
    error GardenRequired();
    error InvalidCity();
    error InvalidGoal();
    error InvalidPlot();
    error InvalidCrop();
    error InvalidAmount();
    error PlotNotEmpty();
    error PlotEmpty();
    error CropNotMature();
    error BreakCooldown();
    error SameBreakCooldown();
    error WeatherAlreadyAppliedToday();
    error InsufficientInventory();
    error InsufficientItem();
    error CannotGiftSelf();
    error HelpWaterLimitReached();

    modifier onlyGardenOwner() {
        if (!gardens[msg.sender].exists) revert GardenRequired();
        _;
    }

    function createGarden(string calldata city, uint16 dailyBreakGoal) external {
        if (gardens[msg.sender].exists) revert GardenAlreadyExists();
        _validateCity(city);
        _validateGoal(dailyBreakGoal);

        gardens[msg.sender] = Garden({
            exists: true,
            city: city,
            dailyBreakGoal: dailyBreakGoal,
            totalBreaks: 0,
            streakDays: 0,
            gardenPoints: 0,
            lastBreakAt: 0,
            lastWeatherAppliedAt: 0
        });

        dailyStats[msg.sender].day = _currentDay();
        characters[msg.sender] = Character({
            level: 1,
            experience: 0,
            affection: 20,
            mood: 80,
            energy: 80,
            autoWaterUses: 0,
            weatherShieldUses: 0,
            equippedAccessory: 0
        });

        emit GardenCreated(msg.sender, city, dailyBreakGoal);
    }

    function updateCity(string calldata city) external onlyGardenOwner {
        _validateCity(city);
        gardens[msg.sender].city = city;
        emit CityUpdated(msg.sender, city);
    }

    function updateDailyBreakGoal(uint16 dailyBreakGoal) external onlyGardenOwner {
        _validateGoal(dailyBreakGoal);
        gardens[msg.sender].dailyBreakGoal = dailyBreakGoal;
        emit DailyBreakGoalUpdated(msg.sender, dailyBreakGoal);
    }

    function completeBreak(BreakType breakType) external onlyGardenOwner {
        _syncDay(msg.sender);

        uint64 nowTs = uint64(block.timestamp);
        Garden storage garden = gardens[msg.sender];
        uint8 breakId = uint8(breakType);

        if (garden.lastBreakAt != 0 && nowTs < garden.lastBreakAt + MIN_BREAK_INTERVAL) revert BreakCooldown();
        if (lastBreakTypeAt[msg.sender][breakId] != 0 && nowTs < lastBreakTypeAt[msg.sender][breakId] + SAME_BREAK_COOLDOWN) {
            revert SameBreakCooldown();
        }

        garden.lastBreakAt = nowTs;
        garden.totalBreaks += 1;
        garden.gardenPoints += 5;
        lastBreakTypeAt[msg.sender][breakId] = nowTs;

        DailyStats storage stats = dailyStats[msg.sender];
        if (breakType == BreakType.EyeRest) stats.eyeRestCount += 1;
        if (breakType == BreakType.Hydration) stats.hydrationCount += 1;
        if (breakType == BreakType.Stretch) stats.stretchCount += 1;
        if (breakType == BreakType.Walk) stats.walkCount += 1;

        _growForBreak(msg.sender, breakId);
        _addCharacterExperience(msg.sender, 2, 1, 0);
        _checkGoalCompletion(msg.sender);

        emit BreakCompleted(msg.sender, breakType, garden.totalBreaks);
    }

    function plant(uint8 plotId, CropType cropType) external onlyGardenOwner {
        _validatePlot(plotId);
        if (cropType == CropType.None) revert InvalidCrop();

        Plot storage plot = plots[msg.sender][plotId];
        if (plot.cropType != CropType.None) revert PlotNotEmpty();

        plot.cropType = cropType;
        plot.stage = GrowthStage.Seed;
        plot.growth = 0;
        plot.health = 80;
        plot.moisture = 50;
        plot.completedBreaks = 0;
        plot.plantedAt = uint64(block.timestamp);
        plot.lastWateredAt = 0;
        plot.maturedAt = 0;
        plot.stolen = false;

        emit CropPlanted(msg.sender, plotId, cropType);
    }

    function water(uint8 plotId) external onlyGardenOwner {
        _water(msg.sender, plotId, 18);
        emit PlotWatered(msg.sender, plotId);
    }

    function applyWeather(WeatherType weatherType, int16 temperature, uint16 rainfall, uint16 windSpeed) external onlyGardenOwner {
        if (weatherType == WeatherType.None) revert InvalidAmount();

        Garden storage garden = gardens[msg.sender];
        uint32 today = _currentDay();
        if (garden.lastWeatherAppliedAt != 0 && _dayOf(garden.lastWeatherAppliedAt) == today) {
            revert WeatherAlreadyAppliedToday();
        }

        garden.lastWeatherAppliedAt = uint64(block.timestamp);

        for (uint8 i = 0; i < PLOT_COUNT; i++) {
            Plot storage plot = plots[msg.sender][i];
            if (plot.cropType == CropType.None) continue;
            _applyWeatherToPlot(msg.sender, plot, weatherType, temperature, rainfall, windSpeed);
        }

        emit WeatherApplied(msg.sender, weatherType);
    }

    function harvest(uint8 plotId) external onlyGardenOwner {
        _validatePlot(plotId);

        Plot storage plot = plots[msg.sender][plotId];
        if (plot.cropType == CropType.None) revert PlotEmpty();
        if (plot.stage != GrowthStage.Mature) revert CropNotMature();

        CropType cropType = plot.cropType;
        uint16 amount = 3;
        _addInventory(msg.sender, cropType, amount);
        _addCharacterExperience(msg.sender, 3, 0, 1);

        delete plots[msg.sender][plotId];

        emit CropHarvested(msg.sender, plotId, cropType, amount);
    }

    function feedCharacter(CropType cropType, uint16 amount) external onlyGardenOwner {
        if (amount == 0) revert InvalidAmount();
        if (cropType == CropType.None) revert InvalidCrop();

        _subtractInventory(msg.sender, cropType, amount);

        uint16 affectionGain = cropType == CropType.Strawberry ? amount * 3 : amount * 2;
        uint16 moodGain = (cropType == CropType.Blueberry || cropType == CropType.Strawberry) ? amount * 3 : amount;
        _addCharacterExperience(msg.sender, amount * 4, moodGain, affectionGain);

        emit CharacterFed(msg.sender, cropType, amount);
    }

    function exchangeCrops(ItemType itemType, uint16 quantity) external onlyGardenOwner {
        if (quantity == 0) revert InvalidAmount();

        uint32 cost = uint32(quantity) * _exchangeCost(itemType);
        _consumeAnyCrops(msg.sender, cost);
        _addItem(msg.sender, itemType, quantity);

        emit ItemExchanged(msg.sender, itemType, quantity);
    }

    function giftCrops(address recipient, CropType cropType, uint16 amount) external onlyGardenOwner {
        if (recipient == msg.sender) revert CannotGiftSelf();
        if (recipient == address(0)) revert InvalidAmount();
        if (amount == 0) revert InvalidAmount();
        if (cropType == CropType.None) revert InvalidCrop();
        if (!gardens[recipient].exists) revert GardenRequired();

        _subtractInventory(msg.sender, cropType, amount);
        _addInventory(recipient, cropType, amount);
        _addCharacterExperience(msg.sender, 1, 0, 0);

        emit CropsGifted(msg.sender, recipient, cropType, amount);
    }

    function helpWater(address target, uint8 plotId) external onlyGardenOwner {
        if (target == msg.sender) revert CannotGiftSelf();
        if (!gardens[target].exists) revert GardenRequired();

        uint32 today = _currentDay();
        if (helpWaterCountByDay[msg.sender][today] >= DAILY_HELP_WATER_LIMIT) revert HelpWaterLimitReached();

        helpWaterCountByDay[msg.sender][today] += 1;
        _water(target, plotId, 12);
        _addCharacterExperience(msg.sender, 1, 1, 0);

        emit FriendHelpedWater(msg.sender, target, plotId);
    }

    function useAutoWater(uint8 plotId) external onlyGardenOwner {
        Character storage character = characters[msg.sender];
        if (character.autoWaterUses == 0) revert InsufficientItem();

        character.autoWaterUses -= 1;
        _water(msg.sender, plotId, 30);

        emit AutoWaterUsed(msg.sender, plotId);
    }

    function getGarden(address user) external view returns (Garden memory) {
        return gardens[user];
    }

    function getAllPlots(address user) external view returns (Plot[4] memory result) {
        for (uint8 i = 0; i < PLOT_COUNT; i++) {
            result[i] = plots[user][i];
        }
    }

    function getInventory(address user) external view returns (Inventory memory) {
        return inventories[user];
    }

    function getItems(address user) external view returns (Items memory) {
        return items[user];
    }

    function getCharacter(address user) external view returns (Character memory) {
        return characters[user];
    }

    function getDailyStats(address user) external view returns (DailyStats memory) {
        return dailyStats[user];
    }

    function _growForBreak(address user, uint8 mainPlotId) private {
        for (uint8 i = 0; i < PLOT_COUNT; i++) {
            Plot storage plot = plots[user][i];
            if (plot.cropType == CropType.None) continue;

            if (i == mainPlotId) {
                plot.growth = _cap(plot.growth, 10);
                plot.health = _cap(plot.health, 2);
                plot.completedBreaks += 1;
            } else {
                plot.growth = _cap(plot.growth, 1);
            }

            _refreshStage(plot);
        }
    }

    function _applyWeatherToPlot(
        address user,
        Plot storage plot,
        WeatherType weatherType,
        int16 temperature,
        uint16 rainfall,
        uint16 windSpeed
    ) private {
        int16 growthDelta;
        int16 healthDelta;
        int16 moistureDelta;

        if (weatherType == WeatherType.Sunny) {
            growthDelta = 3;
            moistureDelta = -8;
        } else if (weatherType == WeatherType.Rainy) {
            moistureDelta = 16;
            healthDelta = 2;
        } else if (weatherType == WeatherType.HeavyRain) {
            moistureDelta = 20;
            healthDelta = -4;
        } else if (weatherType == WeatherType.Hot) {
            moistureDelta = -16;
            healthDelta = -5;
        } else if (weatherType == WeatherType.Cold) {
            growthDelta = -1;
            healthDelta = -1;
        } else if (weatherType == WeatherType.Windy) {
            healthDelta = -6;
        }

        if (temperature >= 3200) moistureDelta -= 3;
        if (temperature <= 0) growthDelta -= 1;
        if (rainfall >= 10) moistureDelta += 2;
        if (windSpeed >= 1200) healthDelta -= 2;

        if (healthDelta < 0 && characters[user].weatherShieldUses > 0) {
            healthDelta = healthDelta / 2;
            characters[user].weatherShieldUses -= 1;
        }

        plot.growth = _applyDelta(plot.growth, growthDelta);
        plot.health = _applyDelta(plot.health, healthDelta);
        plot.moisture = _applyDelta(plot.moisture, moistureDelta);
        _refreshStage(plot);
    }

    function _water(address owner, uint8 plotId, uint16 amount) private {
        _validatePlot(plotId);

        Plot storage plot = plots[owner][plotId];
        if (plot.cropType == CropType.None) revert PlotEmpty();

        plot.moisture = _cap(plot.moisture, amount);
        plot.health = _cap(plot.health, 1);
        plot.lastWateredAt = uint64(block.timestamp);
    }

    function _refreshStage(Plot storage plot) private {
        plot.stage = _stageFor(plot.cropType, plot.growth);
        if (plot.stage == GrowthStage.Mature && plot.maturedAt == 0) {
            plot.maturedAt = uint64(block.timestamp);
        }
    }

    function _stageFor(CropType cropType, uint16 growth) private pure returns (GrowthStage) {
        if (cropType == CropType.None) return GrowthStage.Empty;
        if (growth == 0) return GrowthStage.Seed;
        if (growth < 20) return GrowthStage.Sprout;
        if (growth < 40) return GrowthStage.Growing;
        if (growth < 60) return GrowthStage.Flowering;
        if (growth < 100) return GrowthStage.Fruiting;
        return GrowthStage.Mature;
    }

    function _addInventory(address user, CropType cropType, uint16 amount) private {
        Inventory storage inventory = inventories[user];
        if (cropType == CropType.Blueberry) inventory.blueberries += amount;
        else if (cropType == CropType.Tomato) inventory.tomatoes += amount;
        else if (cropType == CropType.Carrot) inventory.carrots += amount;
        else if (cropType == CropType.Strawberry) inventory.strawberries += amount;
        else revert InvalidCrop();
    }

    function _subtractInventory(address user, CropType cropType, uint16 amount) private {
        Inventory storage inventory = inventories[user];
        if (cropType == CropType.Blueberry) {
            if (inventory.blueberries < amount) revert InsufficientInventory();
            inventory.blueberries -= amount;
        } else if (cropType == CropType.Tomato) {
            if (inventory.tomatoes < amount) revert InsufficientInventory();
            inventory.tomatoes -= amount;
        } else if (cropType == CropType.Carrot) {
            if (inventory.carrots < amount) revert InsufficientInventory();
            inventory.carrots -= amount;
        } else if (cropType == CropType.Strawberry) {
            if (inventory.strawberries < amount) revert InsufficientInventory();
            inventory.strawberries -= amount;
        } else {
            revert InvalidCrop();
        }
    }

    function _consumeAnyCrops(address user, uint32 amount) private {
        Inventory storage inventory = inventories[user];
        uint32 total = inventory.blueberries + inventory.tomatoes + inventory.carrots + inventory.strawberries;
        if (total < amount) revert InsufficientInventory();

        if (amount <= inventory.blueberries) {
            inventory.blueberries -= amount;
            return;
        }
        amount -= inventory.blueberries;
        inventory.blueberries = 0;

        if (amount <= inventory.tomatoes) {
            inventory.tomatoes -= amount;
            return;
        }
        amount -= inventory.tomatoes;
        inventory.tomatoes = 0;

        if (amount <= inventory.carrots) {
            inventory.carrots -= amount;
            return;
        }
        amount -= inventory.carrots;
        inventory.carrots = 0;

        inventory.strawberries -= amount;
    }

    function _addItem(address user, ItemType itemType, uint16 quantity) private {
        Items storage userItems = items[user];
        if (itemType == ItemType.SeedPack) userItems.seedPacks += quantity;
        else if (itemType == ItemType.AutoWaterTicket) {
            userItems.autoWaterTickets += quantity;
            characters[user].autoWaterUses = uint8(_min(uint256(characters[user].autoWaterUses) + quantity, 255));
        } else if (itemType == ItemType.WeatherShield) {
            userItems.weatherShields += quantity;
            characters[user].weatherShieldUses = uint8(_min(uint256(characters[user].weatherShieldUses) + quantity, 255));
        } else if (itemType == ItemType.CharacterAccessory) userItems.characterAccessories += quantity;
        else if (itemType == ItemType.TimerTheme) userItems.timerThemes += quantity;
        else if (itemType == ItemType.FarmDecoration) userItems.farmDecorations += quantity;
    }

    function _exchangeCost(ItemType itemType) private pure returns (uint32) {
        if (itemType == ItemType.AutoWaterTicket) return 3;
        if (itemType == ItemType.WeatherShield) return 4;
        if (itemType == ItemType.CharacterAccessory) return 5;
        if (itemType == ItemType.TimerTheme) return 10;
        if (itemType == ItemType.FarmDecoration) return 8;
        return 5;
    }

    function _addCharacterExperience(address user, uint256 xp, uint16 moodGain, uint16 affectionGain) private {
        Character storage character = characters[user];
        character.experience += uint32(xp);
        character.mood = _cap(character.mood, moodGain);
        character.affection = _cap(character.affection, affectionGain);
        character.energy = _cap(character.energy, 1);

        while (character.level < 50 && character.experience >= uint32(character.level) * 20) {
            character.level += 1;
            character.autoWaterUses = uint8(_min(uint256(character.autoWaterUses) + 1, 255));
            if (character.level >= 3) {
                character.weatherShieldUses = uint8(_min(uint256(character.weatherShieldUses) + 1, 255));
            }
            emit CharacterLeveledUp(user, character.level);
        }
    }

    function _checkGoalCompletion(address user) private {
        DailyStats storage stats = dailyStats[user];
        Garden storage garden = gardens[user];
        uint16 completed = stats.eyeRestCount + stats.hydrationCount + stats.stretchCount + stats.walkCount;

        if (completed >= garden.dailyBreakGoal && lastGoalCompletedDay[user] != stats.day) {
            if (lastGoalCompletedDay[user] + 1 == stats.day) garden.streakDays += 1;
            else garden.streakDays = 1;
            lastGoalCompletedDay[user] = stats.day;
            garden.gardenPoints += 10;
            _addCharacterExperience(user, 5, 3, 2);
            _unlock(user, keccak256("DAILY_GOAL"));
        }

        if (garden.totalBreaks >= 10) _unlock(user, keccak256("TEN_BREAKS"));
        if (stats.eyeRestCount >= 1 && stats.hydrationCount + stats.stretchCount >= 1) _unlock(user, keccak256("BALANCED_DAY"));
    }

    function _unlock(address user, bytes32 achievementId) private {
        if (unlockedAchievements[user][achievementId]) return;
        unlockedAchievements[user][achievementId] = true;
        emit AchievementUnlocked(user, achievementId);
    }

    function _syncDay(address user) private {
        uint32 today = _currentDay();
        if (dailyStats[user].day != today) {
            dailyStats[user] = DailyStats({day: today, eyeRestCount: 0, hydrationCount: 0, stretchCount: 0, walkCount: 0, skippedCount: 0});
        }
    }

    function _validatePlot(uint8 plotId) private pure {
        if (plotId >= PLOT_COUNT) revert InvalidPlot();
    }

    function _validateCity(string calldata city) private pure {
        uint256 cityLength = bytes(city).length;
        if (cityLength == 0 || cityLength > 48) revert InvalidCity();
    }

    function _validateGoal(uint16 goal) private pure {
        if (goal == 0 || goal > 20) revert InvalidGoal();
    }

    function _cap(uint16 value, uint16 delta) private pure returns (uint16) {
        uint256 nextValue = uint256(value) + delta;
        return nextValue > MAX_STAT ? MAX_STAT : uint16(nextValue);
    }

    function _applyDelta(uint16 value, int16 delta) private pure returns (uint16) {
        int256 nextValue = int256(uint256(value)) + delta;
        if (nextValue <= 0) return 0;
        if (nextValue >= int256(uint256(MAX_STAT))) return MAX_STAT;
        return uint16(uint256(nextValue));
    }

    function _currentDay() private view returns (uint32) {
        return uint32(block.timestamp / 1 days);
    }

    function _dayOf(uint64 timestampValue) private pure returns (uint32) {
        return uint32(timestampValue / 1 days);
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
