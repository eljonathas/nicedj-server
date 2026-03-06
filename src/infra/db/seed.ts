import { db } from "./index";
import {
    usersTable,
    roomsTable,
    roomRolesTable,
    badgesTable,
    storeItemsTable,
    walletsTable,
} from "./schema";

async function seed() {
    console.log("🌱 Seeding database...");

    // Admin user (password: admin123)
    const adminPasswordHash = await Bun.password.hash("admin123", { algorithm: "bcrypt", cost: 10 });

    await db.insert(usersTable).values({
        id: "admin-uuid-001",
        username: "admin",
        email: "admin@nicedj.com",
        passwordHash: adminPasswordHash,
        level: 50,
        xp: 5000,
    }).onConflictDoNothing();

    // Demo room
    await db.insert(roomsTable).values({
        id: "room-uuid-001",
        name: "NiceDJ Lounge",
        slug: "nicedj-lounge",
        description: "The official NiceDJ community room. Good vibes only!",
        ownerId: "admin-uuid-001",
        capacity: 200,
        isPrivate: false,
    }).onConflictDoNothing();

    // Admin gets host role in demo room
    await db.insert(roomRolesTable).values({
        id: "role-uuid-001",
        userId: "admin-uuid-001",
        roomId: "room-uuid-001",
        role: "host",
    }).onConflictDoNothing();

    // Demo badges
    const badges = [
        { id: "badge-001", name: "First Steps", description: "Join your first room", imageUrl: "/badges/first-steps.png", triggerCondition: "rooms_joined", triggerThreshold: 1 },
        { id: "badge-002", name: "DJ Debut", description: "Play your first track", imageUrl: "/badges/dj-debut.png", triggerCondition: "tracks_played", triggerThreshold: 1 },
        { id: "badge-003", name: "Crowd Favorite", description: "Receive 100 woots", imageUrl: "/badges/crowd-fav.png", triggerCondition: "total_woots_received", triggerThreshold: 100 },
        { id: "badge-004", name: "Night Owl", description: "Spend 10 hours in rooms", imageUrl: "/badges/night-owl.png", triggerCondition: "hours_in_rooms", triggerThreshold: 10 },
        { id: "badge-005", name: "Veteran DJ", description: "Play 500 tracks", imageUrl: "/badges/veteran.png", triggerCondition: "tracks_played", triggerThreshold: 500 },
    ];
    await db.insert(badgesTable).values(badges).onConflictDoNothing();

    // Store items
    const storeItems = [
        { id: "item-001", name: "Blue Avatar", type: "avatar", price: 100, imageUrl: "/avatars/blue.png" },
        { id: "item-002", name: "Red Avatar", type: "avatar", price: 100, imageUrl: "/avatars/red.png" },
        { id: "item-003", name: "Gold Frame", type: "badge_frame", price: 500, imageUrl: "/frames/gold.png" },
        { id: "item-004", name: "DJ Headphones", type: "cosmetic", price: 250, imageUrl: "/cosmetics/headphones.png" },
        { id: "item-005", name: "Neon Glow", type: "cosmetic", price: 750, imageUrl: "/cosmetics/neon.png" },
    ];
    await db.insert(storeItemsTable).values(storeItems).onConflictDoNothing();

    // Admin wallet
    await db.insert(walletsTable).values({
        userId: "admin-uuid-001",
        balance: 10000,
    }).onConflictDoNothing();

    console.log("✅ Seed complete!");
}

seed().catch((err) => {
    console.error("❌ Seed failed:", err);
    process.exit(1);
});
