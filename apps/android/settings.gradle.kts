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

rootProject.name = "ChernovikAndroid"
include(":app")

if (providers.gradleProperty("includeAndroidSpikes").orNull == "true") {
    include(":spikes")
}
