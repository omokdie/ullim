// 울림 APK 서명 — 안드로이드 SDK 없이 구글 apksig 라이브러리로 v2 서명하고 바로 검증한다.
//   apksig: Maven Central com.android.tools.build:apksig:2.3.0 (구글이 올린 것, v1 · v2 서명/검증)
//     curl -fsSLO https://repo1.maven.org/maven2/com/android/tools/build/apksig/2.3.0/apksig-2.3.0.jar   (SHA-1 은 같은 주소 + .sha1)
//   java --add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED \
//        -cp apksig-2.3.0.jar build/ApkSign.java android/keystore/ullim-release.jks android/keystore/keystore.properties <서명 안 한.apk> <서명한.apk>
//   (--add-exports: apksig 2.3.0 이 JDK 내부 클래스를 읽어서 — JDK 11+ 에서 소스 파일을 바로 실행)
// 입력은 build_android.sh SIGN=0 이 만든(정렬까지 한) APK. 출력의 인증서 SHA-256 을 찍어 주니 울림 키(51:C4:77:B3:…:05:D6:82)인지 확인할 것.
// 안드로이드 7.0(API 24)부터는 v2 서명으로 확인하므로 minSdk 24 인 울림은 v2 만으로 충분하다. v3 은 키를 바꿀 때만 필요하고,
// 같은 키면 v1+v2+v3 로 서명했던 1.3.1 위에도 덮어 설치된다. (apksig 2.3.0 의 v1 서명은 JDK 9+ 에서 돌지 않아 뺌)
import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Properties;

public class ApkSign {
    public static void main(String[] a) throws Exception {
        if (a.length != 4) {
            System.err.println("usage: ApkSign <keystore> <keystore.properties> <in.apk> <out.apk>");
            System.exit(2);
        }
        Properties p = new Properties();
        try (Reader r = new InputStreamReader(new FileInputStream(a[1]), "UTF-8")) { p.load(r); }
        char[] storePass = p.getProperty("storePassword").trim().toCharArray();
        char[] keyPass = p.getProperty("keyPassword", p.getProperty("storePassword")).trim().toCharArray();
        String alias = p.getProperty("keyAlias", "ullim").trim();
        KeyStore ks = KeyStore.getInstance(new File(a[0]), storePass);   // PKCS12 · JKS 자동
        PrivateKey key = (PrivateKey) ks.getKey(alias, keyPass);
        X509Certificate cert = (X509Certificate) ks.getCertificate(alias);
        if (key == null || cert == null) throw new IllegalStateException("no key '" + alias + "' in keystore");

        ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder(alias.toUpperCase(java.util.Locale.ROOT), key,
                Collections.singletonList(cert)).build();
        new ApkSigner.Builder(Collections.singletonList(signer))
                .setInputApk(new File(a[2]))
                .setOutputApk(new File(a[3]))
                .setV1SigningEnabled(false)
                .setV2SigningEnabled(true)
                .setMinSdkVersion(24)
                .build()
                .sign();

        ApkVerifier.Result v = new ApkVerifier.Builder(new File(a[3])).setMinCheckedPlatformVersion(24).build().verify();
        for (ApkVerifier.IssueWithParams e : v.getErrors()) System.err.println("error: " + e);
        if (!v.isVerified() || !v.isVerifiedUsingV2Scheme()) { System.err.println("VERIFY FAILED"); System.exit(1); }
        X509Certificate c = v.getSignerCertificates().get(0);
        byte[] d = MessageDigest.getInstance("SHA-256").digest(c.getEncoded());
        StringBuilder hex = new StringBuilder();
        for (int i = 0; i < d.length; i++) hex.append(i > 0 ? ":" : "").append(String.format("%02X", d[i]));
        System.out.println("signed + verified (v2 " + v.isVerifiedUsingV2Scheme() + ")");
        System.out.println("cert SHA-256 " + hex);
    }
}
