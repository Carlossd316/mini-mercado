plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.supermercadopidu.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.supermercadopidu.app"
        minSdk = 21
        targetSdk = 34
        versionCode = 3
        versionName = "1.2.0"

        val appUrl = (project.findProperty("APP_URL") as String?)
            ?: "https://mini-mercado-seven.vercel.app/"
        buildConfigField("String", "APP_URL", "\"$appUrl\"")
    }

    signingConfigs {
        create("release") {
            val keystoreFile = file("release.keystore")
            if (keystoreFile.exists()) {
                storeFile = keystoreFile
                storePassword = (project.findProperty("KEYSTORE_PASS") as String?) ?: "pidu123456"
                keyAlias = "pidu"
                keyPassword = (project.findProperty("KEYSTORE_PASS") as String?) ?: "pidu123456"
            }
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isDebuggable = false
            val keystoreFile = file("release.keystore")
            signingConfig = if (keystoreFile.exists()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
