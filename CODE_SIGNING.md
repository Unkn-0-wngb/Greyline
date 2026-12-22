# Code signing policy

Greyline releases aren't code signed yet. I'm planning to apply to [SignPath Foundation](https://signpath.org), which signs open source projects for free, and this page is the policy they ask for. Until then, every release is built straight from this repository by GitHub Actions with [release.yml](.github/workflows/release.yml), and comes with build attestations you can check with `gh attestation verify`.

Once it's set up, only `Greyline.exe` gets signed. GitHub Actions builds it from this repository, and each release is approved by hand before it gets signed. `SteamKit2.dll` and `wireproxy.exe` come from their own projects and ship as they are.

## Team

- Committers and reviewers: [Joshua](https://github.com/Unkn-0-wngb)
- Approvers: [Joshua](https://github.com/Unkn-0-wngb)

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

Greyline has no account, no tracking and no server of its own. To draw the globe it asks the public services in the [README](README.md#where-the-data-comes-from) for what's around the world right now, and it checks GitHub for updates twice a day. Places you add are only sent to the weather and search services to look them up. Accounts only get used once you connect them yourself in Settings, and their keys and sign-ins stay on your PC, encrypted with your Windows account.

## Making a signed release

This part is for me, so I don't forget how it works.

Before applying:

1. Every part has to be under an OSI licence. Greyline is MIT, and `THIRD-PARTY-NOTICES.txt` in each release lists the rest. SteamKit2 is LGPL 2.1, which is why it ships as its own file.
2. They only sign projects that are already released in the form that gets signed, so apply after a release is out.
3. Turn on two-factor sign-in for GitHub, and for SignPath once the account exists.
4. Once they approve it, put "Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)" at the top of this page, and link this page from the Releases page as well as the README.

Things they might ask about:

- They don't sign tools that get around security measures. The camera proxy only routes a few public traffic camera feeds that a country keeps to itself, and only for people outside that country, but say so plainly when applying, and be ready to leave it out of signed builds if they ask.
- The product name in the file details has to stay Greyline and the version has to match the tag. Both come from `Wallpaper.csproj` and the tag, so don't change them by hand.

Once SignPath approves the project:

1. In SignPath, add the GitHub.com trusted build system and link it to the project.
2. Call the project `greyline` and the signing policy `release-signing`, and make the policy need a manual approval.
3. Use this artifact configuration:

   ```xml
   <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
     <zip-file>
       <pe-file path="Greyline.exe">
         <authenticode-sign/>
       </pe-file>
     </zip-file>
   </artifact-configuration>
   ```

4. Make a CI user in SignPath that can submit signing requests. In the GitHub repository, add its API token as the secret `SIGNPATH_API_TOKEN`, and the organisation id as the variable `SIGNPATH_ORGANIZATION_ID`.

To release:

1. Add the new version to CHANGELOG.md. The release notes come from there.
2. Push a tag like `v1.2.0`.
3. The workflow builds it on GitHub's own Windows runner. Once the `SIGNPATH_API_TOKEN` secret exists it also sends it to SignPath, and the request has to be approved there within an hour.
4. It then publishes the release with the build, the source zip and their attestations.
