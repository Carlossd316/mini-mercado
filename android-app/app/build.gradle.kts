plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.supermercadopidu.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.supermercadopidu.app"
        minSdk = 21
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"

        val appUrl = (project.findProperty("APP_URL") as String?)
            ?: "https://mini-mercado-seven.vercel.app/"
        buildConfigField("String", "APP_URL", "\"$appUrl\"")
    }

    signingConfigs {
        getByName("debug") {
            enableV1Signing = true
            enableV2Signing = true
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
        release {
            isMinifyEnabled = false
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
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
}

