# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ---- Cheap Hunter release shrinking (R8) ----
# Plugins are found by name from the web side and some read their options by reflection, so all plugin code is kept
# whole: Capacitor itself, the app's own plugins and screens, every npm plugin, and Ionic's native libraries behind
# Camera, Filesystem, Geolocation and File Transfer (Kotlin data classes read and written with Gson). R8 still
# shrinks the large libraries under them (AndroidX, Kotlin, Material, Play services, Compose).
# Geolocation 9 brings Jetpack Compose (Ionic's "native islands", for Android 17's location button): R8 keeps the part
# it reaches, about 0.4 MB of the download. Leaving the islands out of the rule below saved only 33 kB.
-keep class com.getcapacitor.** { *; }
-keep class com.cheaphunter.app.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.equimaps.capacitor_background_geolocation.** { *; }
-keep class io.capawesome.capacitorjs.plugins.** { *; }
-keep class io.ionic.libs.** { *; }
# Methods the WebView page calls by name
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
# Gson: generic types and field names survive
-keepattributes Signature,*Annotation*,InnerClasses,EnclosingMethod,Exceptions
-keep class com.google.gson.reflect.TypeToken { *; }
-keep class * extends com.google.gson.reflect.TypeToken
-keep class * extends com.google.gson.TypeAdapter
-keep class * implements com.google.gson.TypeAdapterFactory
-keepclassmembers,allowobfuscation class * {
    @com.google.gson.annotations.SerializedName <fields>;
}
# Crash reports stay readable (line numbers), without shipping source names
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
