package com.winlator.cmod.mt5

import android.graphics.Bitmap
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.winlator.cmod.R

enum class SetupStage { CHECKING, NO_SPACE, INSTALLING, CREATING_CONTAINER, READY, FAILED }

data class FolderShortcut(val label: String, val path: String)
data class ContainerChoice(val id: Int, val name: String)

data class HomeState(
    val stage: SetupStage = SetupStage.CHECKING,
    val progress: Int = 0,
    val programs: List<InstalledProgram> = emptyList(),
    val icons: Map<String, Bitmap> = emptyMap(),
    val folders: List<FolderShortcut> = emptyList(),
    val containers: List<ContainerChoice> = emptyList(),
    val containerId: Int = 0,
    val runInBackground: Boolean = true,
    val storageAccess: Boolean = true,
    /** Shown over the screen while an installer is copied or a program is prepared. */
    val busy: String? = null,
)

interface HomeActions {
    fun pickInstaller()
    fun openDownloadPage()
    fun launch(program: InstalledProgram)
    fun openTrading()
    fun openFolder(path: String)
    fun openInSystemFiles(path: String)
    fun copyPath(path: String)
    fun openWindowsDesktop()
    fun openFileManager()
    fun openSettings()
    fun retrySetup()
    fun requestStorageAccess()
    fun selectContainer(id: Int)
    fun setRunInBackground(value: Boolean)
}

private val Colors = darkColorScheme(
    primary = Color(0xFF6FB6FF), onPrimary = Color(0xFF00325A),
    primaryContainer = Color(0xFF12426B), onPrimaryContainer = Color(0xFFD3E6FF),
    background = Color(0xFF0E1217), onBackground = Color(0xFFE5E9EF),
    surface = Color(0xFF0E1217), onSurface = Color(0xFFE5E9EF),
    surfaceVariant = Color(0xFF1A2129), onSurfaceVariant = Color(0xFFA9B4C0),
    surfaceContainerLow = Color(0xFF161C23), surfaceContainer = Color(0xFF1A2129), surfaceContainerHigh = Color(0xFF222A33),
    outlineVariant = Color(0xFF2C3641),
)

// Paths stay left-to-right in a right-to-left interface.
private val PathStyle = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp, lineHeight = 15.sp, textDirection = TextDirection.Ltr)

@Composable
fun Mt5HomeScreen(state: HomeState, actions: HomeActions) {
    MaterialTheme(colorScheme = Colors) {
        var details by remember { mutableStateOf<InstalledProgram?>(null) }
        Scaffold(
            topBar = { TopBar(state, actions) },
            floatingActionButton = {
                if (state.stage == SetupStage.READY && state.programs.isNotEmpty()) {
                    ExtendedFloatingActionButton(
                        onClick = actions::pickInstaller,
                        icon = { Icon(painterResource(R.drawable.mt5_ic_add), null, Modifier.size(20.dp)) },
                        text = { Text(stringResource(R.string.mt5_install_program)) },
                    )
                }
            },
        ) { padding ->
            Box(Modifier.fillMaxSize().padding(padding)) {
                when {
                    state.stage != SetupStage.READY -> SetupPanel(state, actions)
                    state.programs.isEmpty() -> FirstInstallPanel(state, actions)
                    else -> ProgramGrid(state, actions) { details = it }
                }
            }
        }
        details?.let { ProgramDetails(it, state.icons[it.key], actions) { details = null } }
        state.busy?.let { BusyDialog(it) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TopBar(state: HomeState, actions: HomeActions) {
    var menu by remember { mutableStateOf(false) }
    TopAppBar(
        title = { Text(stringResource(R.string.mt5_programs), fontWeight = FontWeight.SemiBold) },
        actions = {
            if (state.stage == SetupStage.READY) {
                IconButton(onClick = actions::openFileManager) {
                    Icon(painterResource(R.drawable.mt5_ic_folder), stringResource(R.string.mt5_files), Modifier.size(24.dp))
                }
                Box {
                    IconButton(onClick = { menu = true }) {
                        Icon(painterResource(R.drawable.mt5_ic_more), stringResource(R.string.mt5_options), Modifier.size(24.dp))
                    }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem(
                            text = {
                                Column(Modifier.widthIn(max = 240.dp)) {
                                    Text(stringResource(R.string.mt5_run_in_background))
                                    Text(stringResource(R.string.mt5_run_in_background_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            },
                            trailingIcon = { Switch(state.runInBackground, null) },
                            onClick = { actions.setRunInBackground(!state.runInBackground) },
                        )
                        if (state.containers.size > 1) {
                            HorizontalDivider()
                            Text(stringResource(R.string.mt5_install_into), Modifier.padding(horizontal = 12.dp, vertical = 8.dp), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            state.containers.forEach { choice ->
                                DropdownMenuItem(
                                    text = { Text(choice.name) },
                                    leadingIcon = { RadioButton(choice.id == state.containerId, null) },
                                    onClick = { actions.selectContainer(choice.id) },
                                )
                            }
                        }
                        HorizontalDivider()
                        DropdownMenuItem(text = { Text(stringResource(R.string.mt5_windows_desktop)) }, onClick = { menu = false; actions.openWindowsDesktop() })
                        DropdownMenuItem(text = { Text(stringResource(R.string.mt5_engine_settings)) }, onClick = { menu = false; actions.openSettings() })
                    }
                }
            }
        },
    )
}

@Composable
private fun ProgramGrid(state: HomeState, actions: HomeActions, onDetails: (InstalledProgram) -> Unit) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(152.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (state.programs.any { it.kind == ProgramKind.TERMINAL }) item(span = { GridItemSpan(maxLineSpan) }) { TradingCard(actions) }
        items(state.programs, key = { it.key }) { program ->
            ProgramTile(program, state.icons[program.key], { actions.launch(program) }, { onDetails(program) })
        }
        item(span = { GridItemSpan(maxLineSpan) }) { Folders(state, actions) }
    }
}

@Composable
private fun TradingCard(actions: HomeActions) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.primaryContainer)
            .clickable(role = Role.Button, onClick = actions::openTrading).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(stringResource(R.string.mt5_trading), fontWeight = FontWeight.SemiBold, fontSize = 18.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
        Text(stringResource(R.string.mt5_trading_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ProgramTile(program: InstalledProgram, icon: Bitmap?, onLaunch: () -> Unit, onDetails: () -> Unit) {
    val options = stringResource(R.string.mt5_paths_and_options)
    Box(
        Modifier.clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surfaceVariant)
            .combinedClickable(role = Role.Button, onLongClickLabel = options, onLongClick = onDetails, onClick = onLaunch)
    ) {
        Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 20.dp, bottom = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            ProgramIcon(icon, 64)
            Spacer(Modifier.height(10.dp))
            Text(program.name, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center, maxLines = 2, minLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(4.dp))
            Text(program.windowsFolder, style = PathStyle, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, maxLines = 2, minLines = 2, overflow = TextOverflow.Ellipsis)
        }
        IconButton(onClick = onDetails, modifier = Modifier.align(Alignment.TopEnd)) {
            Icon(painterResource(R.drawable.mt5_ic_more), options, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ProgramIcon(icon: Bitmap?, size: Int) {
    if (icon != null) Image(icon.asImageBitmap(), null, Modifier.size(size.dp))
    else Image(painterResource(R.drawable.mt5_ic_program), null, Modifier.size(size.dp))
}

@Composable
private fun Folders(state: HomeState, actions: HomeActions) {
    Column(Modifier.padding(top = 12.dp)) {
        Text(stringResource(R.string.mt5_folders), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.folders.forEach { folder -> AssistChip(onClick = { actions.openFolder(folder.path) }, label = { Text(folder.label, style = LocalTextStyle.current.copy(textDirection = TextDirection.Ltr)) }) }
        }
        if (!state.storageAccess) StorageAccessRow(actions)
    }
}

@Composable
private fun StorageAccessRow(actions: HomeActions) {
    Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.mt5_storage_access_note), Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = actions::requestStorageAccess) { Text(stringResource(R.string.mt5_allow)) }
    }
}

@Composable
private fun CenteredPanel(content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 420.dp).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

@Composable
private fun SetupPanel(state: HomeState, actions: HomeActions) = CenteredPanel {
    val (title, note) = when (state.stage) {
        SetupStage.NO_SPACE -> R.string.mt5_no_space to R.string.mt5_no_space_note
        SetupStage.FAILED -> R.string.mt5_setup_failed to R.string.mt5_setup_failed_note
        SetupStage.CREATING_CONTAINER -> R.string.mt5_creating_container to R.string.mt5_setup_note
        else -> R.string.mt5_preparing to R.string.mt5_setup_note
    }
    Text(stringResource(title), style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
    Text(stringResource(note), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    when (state.stage) {
        SetupStage.INSTALLING -> {
            LinearProgressIndicator({ state.progress / 100f }, Modifier.fillMaxWidth().padding(top = 8.dp))
            Text("${state.progress}%", style = MaterialTheme.typography.labelLarge)
        }
        SetupStage.CHECKING, SetupStage.CREATING_CONTAINER -> LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 8.dp))
        else -> Button(onClick = actions::retrySetup) { Text(stringResource(R.string.mt5_retry)) }
    }
}

@Composable
private fun FirstInstallPanel(state: HomeState, actions: HomeActions) = CenteredPanel {
    Text(stringResource(R.string.mt5_first_install), style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
    Text(stringResource(R.string.mt5_first_install_note), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    Spacer(Modifier.height(4.dp))
    Button(onClick = actions::pickInstaller, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text(stringResource(R.string.mt5_pick_installer)) }
    OutlinedButton(onClick = actions::openDownloadPage, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text(stringResource(R.string.mt5_download_installer)) }
    if (!state.storageAccess) StorageAccessRow(actions)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ProgramDetails(program: InstalledProgram, icon: Bitmap?, actions: HomeActions, onDismiss: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        ProgramDetailsContent(program, icon, actions, onDismiss)
    }
}

@Composable
internal fun ProgramDetailsContent(program: InstalledProgram, icon: Bitmap?, actions: HomeActions, onDismiss: () -> Unit) {
    Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ProgramIcon(icon, 48)
            Text(program.name, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            Button(onClick = { onDismiss(); actions.launch(program) }) { Text(stringResource(R.string.mt5_run)) }
        }
        PathBlock(stringResource(R.string.mt5_install_folder), program.windowsFolder, program.folder.path, actions, onDismiss)
        program.dataFolder?.let { data ->
            PathBlock(stringResource(R.string.mt5_mql5_folder), null, java.io.File(data, "MQL5").takeIf { it.isDirectory }?.path ?: data.path, actions, onDismiss)
        }
    }
}

@Composable
private fun PathBlock(title: String, windowsPath: String?, androidPath: String, actions: HomeActions, onDismiss: () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 4.dp)) {
        Text(title, style = MaterialTheme.typography.labelLarge)
        if (windowsPath != null) Text(windowsPath, Modifier.fillMaxWidth().padding(top = 6.dp), style = PathStyle.copy(fontSize = 12.sp, textAlign = TextAlign.Left))
        Text(androidPath, Modifier.fillMaxWidth().padding(top = 6.dp), style = PathStyle.copy(textAlign = TextAlign.Left), color = MaterialTheme.colorScheme.onSurfaceVariant)
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow {
            TextButton(onClick = { onDismiss(); actions.openFolder(androidPath) }) { Text(stringResource(R.string.mt5_open_folder)) }
            TextButton(onClick = { actions.copyPath(androidPath) }) { Text(stringResource(R.string.mt5_copy_path)) }
            TextButton(onClick = { onDismiss(); actions.openInSystemFiles(androidPath) }) { Text(stringResource(R.string.mt5_open_in_phone_files)) }
        }
    }
}

@Composable
private fun BusyDialog(message: String) {
    AlertDialog(onDismissRequest = {}, confirmButton = {}, text = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            CircularProgressIndicator(Modifier.size(28.dp))
            Text(message)
        }
    })
}
