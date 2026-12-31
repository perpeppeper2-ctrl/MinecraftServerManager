# Server Manager and catalog • Windows 0.1.5

## Returning to an active world

Server Manager checks the local Fabric listener separately from the address players join. If Gate listens on 25565 and Fabric on 25566, players still use 25565. On Windows, a Java process must match the server working directory and the server.jar launch argument. A Minecraft status response confirms readiness. A different listener keeps the port conflict warning.

An instance opened by a previous manager can be joined while online. Its console shows recent log lines in read-only mode. The new window has no access to the original command stream. To regain controls during a planned maintenance window, stop the instance in its original window or use /stop in the game as an operator. Wait for the world to finish saving and the port to become free. Start the instance once in Server Manager.

Closing a window with active managed children minimizes it. Stop those servers normally before exiting the application.

## Catalog

The selected server determines the Minecraft version. The catalog starts with Modrinth project downloads in descending order. Selecting a title opens the project page for requirements and installation notes.

- Popular Mods filters Fabric projects that list server support. Stop the target server before installing. Check required dependencies separately.
- Resource Packs saves a ZIP in the library or the resourcepacks directory of a matching Prism profile. Enable the pack in Minecraft under Options → Resource Packs.
- Modpacks saves a Fabric .mrpack archive. Use Prism Launcher → Add Instance → Import. This creates a separate client profile. It does not deploy a server pack.

The library lives under the desktop app data directory in pack-library. Use the folder button to browse the selected destination. Pack downloads are limited to 128 MiB per file and checked against the release SHA-512 and expected JSON manifest. Existing archives are preserved. The app does not extract archives.

