pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "SuperApp"

include(
    ":app",
    ":core:common",
    ":core:network",
    ":core:security",
    ":core:navigation",
    ":core:design-system",
    ":core:file-manager",
    ":core:media-player",
    ":feature:authentication",
    ":feature:home",
    ":feature:chat",
    ":feature:groups",
    ":feature:video",
    ":feature:music",
    ":feature:cloud-drive",
    ":feature:file-sharing",
    ":feature:social-feed",
    ":feature:stories",
    ":feature:calls",
    ":feature:notifications",
    ":feature:profile",
    ":feature:settings"
)
